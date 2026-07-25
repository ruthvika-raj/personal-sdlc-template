import { randomBytes } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation } from '../prisma/prisma-errors';
import { hashPassword } from '../auth/password.util';
import { MailService } from '../mail/mail.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { SignupDto } from './dto/signup.dto';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Business logic for accounts. Prisma + Mail are injected by NestJS (DI).
@Injectable()
export class AccountsService {
  // Never expose the verification token/expiry in API responses.
  private readonly publicOmit = {
    verificationToken: true,
    verificationTokenExpiresAt: true,
  } as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  create(dto: CreateAccountDto) {
    return this.prisma.account.create({
      data: { name: dto.name, email: dto.email },
      omit: this.publicOmit,
    });
  }

  findAll() {
    return this.prisma.account.findMany({ omit: this.publicOmit });
  }

  async findOne(id: string) {
    const account = await this.prisma.account.findUnique({
      where: { id },
      omit: this.publicOmit,
    });
    if (!account) {
      throw new NotFoundException(`Account ${id} not found`);
    }
    return account;
  }

  async update(id: string, dto: UpdateAccountDto) {
    await this.findOne(id); // throws 404 if it doesn't exist
    return this.prisma.account.update({
      where: { id },
      data: { ...dto },
      omit: this.publicOmit,
    });
  }

  async remove(id: string) {
    await this.findOne(id); // throws 404 if it doesn't exist
    return this.prisma.account.delete({
      where: { id },
      omit: this.publicOmit,
    });
  }

  // Public signup: create a PENDING account + verification token, email the link.
  async signup(dto: SignupDto) {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);
    const passwordHash = await hashPassword(dto.password);

    try {
      const account = await this.prisma.account.create({
        data: {
          name: dto.name,
          email: dto.email,
          status: 'PENDING',
          verificationToken: token,
          verificationTokenExpiresAt: expiresAt,
          // Create the account's first user (the owner) atomically.
          users: { create: { email: dto.email, role: 'OWNER', passwordHash } },
        },
        omit: this.publicOmit,
      });
      await this.mail.sendActivation(dto.email, token);
      return account;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  // Consume a verification token: mark ACTIVE and clear the token.
  async verify(token: string | undefined) {
    if (!token) {
      throw new BadRequestException('token is required');
    }
    const account = await this.prisma.account.findFirst({
      where: { verificationToken: token },
    });
    if (!account) {
      throw new BadRequestException('Invalid verification token');
    }
    if (
      !account.verificationTokenExpiresAt ||
      account.verificationTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Verification token has expired');
    }
    return this.prisma.account.update({
      where: { id: account.id },
      data: {
        status: 'ACTIVE',
        verificationToken: null,
        verificationTokenExpiresAt: null,
      },
      omit: this.publicOmit,
    });
  }
}
