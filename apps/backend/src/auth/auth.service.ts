import { randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { comparePassword, hashPassword } from './password.util';
import { sha256Hex } from './token.util';
import { LoginDto } from './dto/login.dto';
import { AuthPayload } from './auth.types';

const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ?? 'dev-insecure-refresh-secret-change-me';
const REFRESH_EXPIRES_IN = Number(
  process.env.JWT_REFRESH_EXPIRES_IN_SECONDS ?? 604800,
);
const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
  ) {}

  async login(dto: LoginDto): Promise<Tokens> {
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

    return this.issueTokens({
      id: user.id,
      email: user.email,
      accountId: user.accountId,
      role: user.role,
    });
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string }>(refreshToken, {
        secret: REFRESH_SECRET,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    // Reject if logged out (no stored hash) or the token isn't the current one
    // (rotation invalidated it).
    if (
      !user ||
      !user.refreshTokenHash ||
      user.refreshTokenHash !== sha256Hex(refreshToken)
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    return this.issueTokens({
      id: user.id,
      email: user.email,
      accountId: user.accountId,
      role: user.role,
    });
  }

  async logout(userId: string): Promise<{ success: true }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash: null },
    });
    return { success: true };
  }

  // Always returns success (never reveals whether the email exists). Only
  // sends the email when the user is real.
  async forgotPassword(email: string): Promise<{ success: true }> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      const token = randomBytes(32).toString('hex');
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          resetTokenHash: sha256Hex(token),
          resetTokenExpiresAt: new Date(Date.now() + RESET_TTL_MS),
        },
      });
      await this.mail.sendPasswordReset(email, token);
    }
    return { success: true };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ success: true }> {
    const user = await this.prisma.user.findFirst({
      where: { resetTokenHash: sha256Hex(token) },
    });
    if (
      !user ||
      !user.resetTokenExpiresAt ||
      user.resetTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(newPassword),
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        refreshTokenHash: null, // revoke all existing sessions
      },
    });
    return { success: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      omit: {
        passwordHash: true,
        refreshTokenHash: true,
        resetTokenHash: true,
        resetTokenExpiresAt: true,
      },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }

  // Sign a new access + refresh pair and persist the new refresh token's hash
  // (rotation: any previous refresh token stops working).
  private async issueTokens(user: {
    id: string;
    email: string;
    accountId: string;
    role: string;
  }): Promise<Tokens> {
    const payload: AuthPayload = {
      sub: user.id,
      email: user.email,
      accountId: user.accountId,
      role: user.role,
    };
    const accessToken = await this.jwt.signAsync(payload);
    // jti makes every refresh token unique even if two are issued in the same
    // second — otherwise identical {sub}+iat would produce an identical JWT and
    // rotation wouldn't actually change the token.
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, jti: randomUUID() },
      { secret: REFRESH_SECRET, expiresIn: REFRESH_EXPIRES_IN },
    );
    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: sha256Hex(refreshToken) },
    });
    return { accessToken, refreshToken };
  }
}
