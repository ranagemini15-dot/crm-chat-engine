import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import { Injectable, NestMiddleware, BadRequestException } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

export interface TenantContextStore {
  tenantId?: string;
  traceId: string;
}

export const tenantContextStorage = new AsyncLocalStorage<TenantContextStore>();

const uuidSchema = z.string().uuid();

export interface RequestWithTenant extends Request {
  tenantId?: string;
  traceId?: string;
}

@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  use(req: RequestWithTenant, res: Response, next: NextFunction): void {
    const rawTraceId = req.header('x-request-id');
    const traceId = rawTraceId && rawTraceId.trim().length > 0 ? rawTraceId.trim() : randomUUID();

    const rawTenantId = req.header('x-tenant-id');
    let tenantId: string | undefined;

    if (rawTenantId !== undefined && rawTenantId.trim().length > 0) {
      const parsed = uuidSchema.safeParse(rawTenantId.trim());
      if (!parsed.success) {
        throw new BadRequestException('Format x-tenant-id tidak valid (harus UUID).');
      }
      tenantId = parsed.data;
    }

    req.tenantId = tenantId;
    req.traceId = traceId;
    res.setHeader('x-request-id', traceId);

    tenantContextStorage.run({ tenantId, traceId }, () => {
      next();
    });
  }
}
