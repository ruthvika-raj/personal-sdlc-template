import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation } from '../prisma/prisma-errors';
import { hashPassword } from '../auth/password.util';
import { CreateUserDto } from './dto/create-user.dto';

@Injectable()
export class UsersService {
  // Never expose secret fields in API responses.
  private readonly publicOmit = {
    passwordHash: true,
    refreshTokenHash: true,
    resetTokenHash: true,
    resetTokenExpiresAt: true,
  } as const;

  constructor(private readonly prisma: PrismaService) {}

  async create(accountId: string, dto: CreateUserDto) {
    await this.assertAccountExists(accountId);
    const passwordHash = dto.password
      ? await hashPassword(dto.password)
      : undefined;
    try {
      return await this.prisma.user.create({
        data: {
          email: dto.email,
          name: dto.name,
          role: dto.role, // undefined → DB default MEMBER
          passwordHash,
          accountId,
        },
        omit: this.publicOmit,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A user with this email already exists');
      }
      throw error;
    }
  }

  async findByAccount(accountId: string) {
    await this.assertAccountExists(accountId);
    return this.prisma.user.findMany({
      where: { accountId },
      omit: this.publicOmit,
    });
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      omit: this.publicOmit,
    });
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }
    return user;
  }

  private async assertAccountExists(accountId: string) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
  }
}
