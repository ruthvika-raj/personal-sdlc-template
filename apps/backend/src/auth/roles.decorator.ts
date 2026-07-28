import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';

// Tags a route with the roles allowed to access it, e.g. @Roles('OWNER').
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
