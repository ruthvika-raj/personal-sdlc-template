import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';

// No controller-level prefix: routes are spelled out so users can be both
// account-scoped (nested under /accounts) and addressed directly (/users/:id).
@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post('accounts/:accountId/users')
  create(@Param('accountId') accountId: string, @Body() dto: CreateUserDto) {
    return this.users.create(accountId, dto);
  }

  @Get('accounts/:accountId/users')
  findByAccount(@Param('accountId') accountId: string) {
    return this.users.findByAccount(accountId);
  }

  @Get('users/:id')
  findOne(@Param('id') id: string) {
    return this.users.findOne(id);
  }
}
