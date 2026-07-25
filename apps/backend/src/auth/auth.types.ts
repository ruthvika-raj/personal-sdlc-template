import { Request } from 'express';

// What we encode into the JWT and read back out of it.
export interface AuthPayload {
  sub: string; // user id
  email: string;
  accountId: string;
  role: string;
}

// An Express request after the JwtAuthGuard has attached the user.
export type AuthenticatedRequest = Request & { user: AuthPayload };
