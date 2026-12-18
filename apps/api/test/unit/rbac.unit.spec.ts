import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../src/modules/auth/roles.guard';

function mockContext(role: string, requiredRoles?: string[]) {
  const reflector = {
    getAllAndOverride: () => requiredRoles,
  } as unknown as Reflector;
  const guard = new RolesGuard(reflector);
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user: { role } }),
    }),
  } as never;
  return { guard, ctx };
}

describe('Enterprise RBAC RolesGuard', () => {
  it('allows any authenticated role when no @Roles metadata is set', () => {
    const { guard, ctx } = mockContext('agent', undefined);
    assert.equal(guard.canActivate(ctx), true);
  });

  it('allows owner across all restricted endpoints', () => {
    const { guard, ctx } = mockContext('owner', ['admin']);
    assert.equal(guard.canActivate(ctx), true);
  });

  it('allows supervisor on supervisor-level routes', () => {
    const { guard, ctx } = mockContext('supervisor', ['owner', 'admin', 'supervisor']);
    assert.equal(guard.canActivate(ctx), true);
  });

  it('rejects agent with ForbiddenException on admin-only routes', () => {
    const { guard, ctx } = mockContext('agent', ['owner', 'admin']);
    assert.throws(() => guard.canActivate(ctx), ForbiddenException);
  });

  it('allows super_admin and rejects tenant owner on super_admin-only routes', () => {
    const ok = mockContext('super_admin', ['super_admin']);
    assert.equal(ok.guard.canActivate(ok.ctx), true);
    const denied = mockContext('owner', ['super_admin']);
    assert.throws(() => denied.guard.canActivate(denied.ctx), ForbiddenException);
  });
});
