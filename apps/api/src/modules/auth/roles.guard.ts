import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from './jwt-auth.guard';

export type UserRole = 'owner' | 'admin' | 'supervisor' | 'agent';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userRole = (req.user?.role ?? 'agent').toLowerCase() as UserRole;

    // Owner inherits all permissions
    if (userRole === 'owner' || requiredRoles.includes(userRole)) {
      return true;
    }

    throw new ForbiddenException(
      `Akses ditolak: peran '${userRole}' tidak memiliki izin untuk aksi ini.`,
    );
  }
}
