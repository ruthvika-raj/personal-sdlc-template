import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { comparePassword } from './password.util';
import { LoginDto } from './dto/login.dto';
import { AuthPayload } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: LoginDto): Promise<{ accessToken: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { account: { select: { status: true } } },
    });

    // Generic 401 whether the email is unknown, the user has no password,
    // or the password is wrong — don't reveal which.
    if (
      !user ||
      !user.passwordHash ||
      !(await comparePassword(dto.password, user.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Credentials are valid — now require a verified account.
    if (user.account.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is not verified');
    }

    const payload: AuthPayload = {
      sub: user.id,
      email: user.email,
      accountId: user.accountId,
      role: user.role,
    };
    const accessToken = await this.jwt.signAsync(payload);
    return { accessToken };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      omit: { passwordHash: true },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
