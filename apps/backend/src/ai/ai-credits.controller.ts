import { Controller, Get, UseGuards } from '@nestjs/common';
import { AiCreditsService } from './ai-credits.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

// A quota you cannot inspect is a trap, so the balance is readable by any
// authenticated member of the account.
@Controller('ai/credits')
@UseGuards(JwtAuthGuard)
export class AiCreditsController {
  constructor(private readonly credits: AiCreditsService) {}

  @Get()
  balance(@CurrentUser() user: AuthPayload) {
    return this.credits.balance(user.accountId);
  }
}
