import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedRequest, AuthPayload } from './auth.types';

// Injects the authenticated user (the JWT payload the JwtAuthGuard attached)
// into a controller handler: `findAll(@CurrentUser() user: AuthPayload)`.
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPayload => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return req.user;
  },
);
