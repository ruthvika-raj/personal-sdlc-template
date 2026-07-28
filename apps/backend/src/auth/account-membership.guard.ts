import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthenticatedRequest } from './auth.types';

// Tenancy check: the authenticated user may only act on their OWN account,
// i.e. the :accountId in the URL must match the accountId in their token.
@Injectable()
export class AccountMembershipGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const accountId = req.params.accountId;
    if (!req.user || req.user.accountId !== accountId) {
      throw new ForbiddenException('Not a member of this account');
    }
    return true;
  }
}
