import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

// Business logic for accounts. PrismaService is injected by NestJS (DI).
@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateAccountDto) {
    return this.prisma.account.create({ data: { name: dto.name } });
  }

  findAll() {
    return this.prisma.account.findMany();
  }

  async findOne(id: string) {
    const account = await this.prisma.account.findUnique({ where: { id } });
    if (!account) {
      throw new NotFoundException(`Account ${id} not found`);
    }
    return account;
  }

  async update(id: string, dto: UpdateAccountDto) {
    await this.findOne(id); // throws 404 if it doesn't exist
    return this.prisma.account.update({ where: { id }, data: { ...dto } });
  }

  async remove(id: string) {
    await this.findOne(id); // throws 404 if it doesn't exist
    return this.prisma.account.delete({ where: { id } });
  }
}
