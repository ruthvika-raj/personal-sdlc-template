import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AccountMembershipGuard } from '../auth/account-membership.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

// No controller-level prefix: routes are spelled out so users can be both
// account-scoped (nested under /accounts) and addressed directly (/users/:id).
@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  // Guard order matters: authenticate → check tenancy → check role.
  @Post('accounts/:accountId/users')
  @UseGuards(JwtAuthGuard, AccountMembershipGuard, RolesGuard)
  @Roles('OWNER')
  create(@Param('accountId') accountId: string, @Body() dto: CreateUserDto) {
    return this.users.create(accountId, dto);
  }

  @Get('accounts/:accountId/users')
  @UseGuards(JwtAuthGuard, AccountMembershipGuard)
  findByAccount(@Param('accountId') accountId: string) {
    return this.users.findByAccount(accountId);
  }

  @Get('users/:id')
  findOne(@Param('id') id: string) {
    return this.users.findOne(id);
  }
}
