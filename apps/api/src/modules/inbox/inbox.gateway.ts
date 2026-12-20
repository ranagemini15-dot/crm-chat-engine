import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { sql } from 'drizzle-orm';
import type { Server, Socket } from 'socket.io';
import { DatabaseService } from '../../database/database.service';
import type { JwtUserPayload } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

const SESSION_CACHE_TTL_SEC = 300;

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/inbox',
})
export class InboxGateway implements OnGatewayConnection {
  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ||
        (client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '');

      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtUserPayload>(token, {
        secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
      });

      const cacheKey = `auth:tv:${payload.sub}`;
      const cached = await this.redisService.client.get(cacheKey).catch(() => null);
      let currentTv: number;

      if (cached === 'revoked') {
        client.disconnect(true);
        return;
      } else if (cached !== null && /^\d+$/.test(cached)) {
        currentTv = Number(cached);
      } else {
        const stateRes = await this.databaseService.db.execute<{
          is_active: boolean;
          is_deleted: boolean;
          token_version: number;
        }>(sql`SELECT * FROM auth_get_user_session_state(${payload.sub}::uuid)`);
        const state = stateRes.rows[0];
        if (!state || !state.is_active || state.is_deleted) {
          await this.redisService.client
            .set(cacheKey, 'revoked', 'EX', SESSION_CACHE_TTL_SEC)
            .catch(() => null);
          client.disconnect(true);
          return;
        }
        currentTv = Number(state.token_version ?? 1);
        await this.redisService.client
          .set(cacheKey, String(currentTv), 'EX', SESSION_CACHE_TTL_SEC)
          .catch(() => null);
      }

      if (Number(payload.tv ?? 1) !== currentTv) {
        client.disconnect(true);
        return;
      }

      await client.join(`tenant:${payload.tenantId}`);
    } catch {
      client.disconnect(true);
    }
  }

  emitToTenant(tenantId: string, event: string, data: Record<string, unknown>): void {
    this.server?.to(`tenant:${tenantId}`).emit(event, data);
  }
}
