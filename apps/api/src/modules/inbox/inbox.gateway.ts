import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { eq, sql } from 'drizzle-orm';
import type { Server, Socket } from 'socket.io';
import { DatabaseService } from '../../database/database.service';
import { users } from '../../database/schema';
import type { JwtUserPayload } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

const SESSION_CACHE_TTL_SEC = 300;
const AGENT_PRESENCE_TTL_SEC = 6 * 3600;

interface SocketUserData {
  userId: string;
  tenantId: string;
  fullName: string;
  email: string;
}

interface PresenceEntry {
  userId: string;
  fullName: string;
  socketIds: Set<string>;
  isTyping: boolean;
}

export interface ConversationViewer {
  userId: string;
  fullName: string;
  isTyping: boolean;
}

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: '/inbox',
})
export class InboxGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly presenceByConv = new Map<string, Map<string, PresenceEntry>>();
  private readonly socketConvs = new Map<string, Set<string>>();
  private readonly userSockets = new Map<string, Set<string>>();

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

      const fullName = await this.resolveUserFullName(payload);
      const userData: SocketUserData = {
        userId: payload.sub,
        tenantId: payload.tenantId,
        fullName,
        email: payload.email,
      };
      client.data = { ...(client.data ?? {}), ...userData };

      await client.join(`tenant:${payload.tenantId}`);
      await this.markAgentPresence(payload.tenantId, payload.sub, client.id, 'connect');
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const data = client.data as Partial<SocketUserData> | undefined;
    if (data?.tenantId && data.userId) {
      void this.markAgentPresence(data.tenantId, data.userId, client.id, 'disconnect');
    }
    const convKeys = this.socketConvs.get(client.id);
    if (!convKeys || !data?.tenantId || !data.userId) {
      this.socketConvs.delete(client.id);
      return;
    }

    for (const convKey of Array.from(convKeys)) {
      const separatorIdx = convKey.indexOf(':');
      const conversationId = separatorIdx >= 0 ? convKey.slice(separatorIdx + 1) : convKey;
      this.removeSocketPresence(data.tenantId, conversationId, data.userId, client.id);
    }

    this.socketConvs.delete(client.id);
  }

  @SubscribeMessage('conversation:join')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<void> {
    const data = client.data as Partial<SocketUserData> | undefined;
    const conversationId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
    if (!data?.tenantId || !data.userId || !conversationId) return;

    const convKey = this.makeConvKey(data.tenantId, conversationId);
    await client.join(`conv:${convKey}`);

    let convMap = this.presenceByConv.get(convKey);
    if (!convMap) {
      convMap = new Map<string, PresenceEntry>();
      this.presenceByConv.set(convKey, convMap);
    }

    const existing = convMap.get(data.userId);
    if (existing) {
      existing.socketIds.add(client.id);
      existing.fullName = data.fullName || data.email || 'Agen';
    } else {
      convMap.set(data.userId, {
        userId: data.userId,
        fullName: data.fullName || data.email || 'Agen',
        socketIds: new Set([client.id]),
        isTyping: false,
      });
    }

    let joinedSet = this.socketConvs.get(client.id);
    if (!joinedSet) {
      joinedSet = new Set<string>();
      this.socketConvs.set(client.id, joinedSet);
    }
    joinedSet.add(convKey);

    this.broadcastPresence(data.tenantId, conversationId);
  }

  @SubscribeMessage('conversation:leave')
  async handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<void> {
    const data = client.data as Partial<SocketUserData> | undefined;
    const conversationId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
    if (!data?.tenantId || !data.userId || !conversationId) return;

    const convKey = this.makeConvKey(data.tenantId, conversationId);
    await client.leave(`conv:${convKey}`);

    const joinedSet = this.socketConvs.get(client.id);
    if (joinedSet) {
      joinedSet.delete(convKey);
      if (joinedSet.size === 0) {
        this.socketConvs.delete(client.id);
      }
    }

    this.removeSocketPresence(data.tenantId, conversationId, data.userId, client.id);
  }

  @SubscribeMessage('typing:start')
  handleTypingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: string },
  ): void {
    this.updateTypingState(client, body?.conversationId, true);
  }

  @SubscribeMessage('typing:stop')
  handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: string },
  ): void {
    this.updateTypingState(client, body?.conversationId, false);
  }

  @SubscribeMessage('agent:heartbeat')
  handleAgentHeartbeat(@ConnectedSocket() client: Socket): void {
    const data = client.data as Partial<SocketUserData> | undefined;
    if (!data?.tenantId || !data.userId) return;
    void this.markAgentPresence(data.tenantId, data.userId, client.id, 'heartbeat');
  }

  private async markAgentPresence(
    tenantId: string,
    userId: string,
    socketId: string,
    action: 'connect' | 'disconnect' | 'heartbeat',
  ): Promise<void> {
    const key = `${tenantId}:${userId}`;
    let set = this.userSockets.get(key);
    if (!set && action !== 'disconnect') {
      set = new Set<string>();
      this.userSockets.set(key, set);
    }
    if (action === 'connect' || action === 'heartbeat') {
      set!.add(socketId);
    } else if (set) {
      set.delete(socketId);
      if (set.size === 0) {
        this.userSockets.delete(key);
      }
    }

    const connectedSockets = this.userSockets.get(key)?.size ?? 0;
    const status: 'online' | 'offline' = connectedSockets > 0 ? 'online' : 'offline';
    const redisKey = `presence:tenant:${tenantId}:agents`;
    const payload = JSON.stringify({
      status,
      connectedSockets,
      lastSeenAt: new Date().toISOString(),
    });
    try {
      await this.redisService.client.hset(redisKey, userId, payload);
      await this.redisService.client.expire(redisKey, AGENT_PRESENCE_TTL_SEC);
    } catch {
      // ignore redis presence failures so inbox chat is unaffected
    }
  }

  emitToTenant(tenantId: string, event: string, data: Record<string, unknown>): void {
    this.server?.to(`tenant:${tenantId}`).emit(event, data);
  }

  emitMessageStatus(
    tenantId: string,
    payload: { conversationId: string; messageId: string; status: string },
  ): void {
    this.emitToTenant(tenantId, 'message:status', payload);
  }

  private updateTypingState(client: Socket, rawConvId: unknown, isTyping: boolean): void {
    const data = client.data as Partial<SocketUserData> | undefined;
    const conversationId = typeof rawConvId === 'string' ? rawConvId.trim() : '';
    if (!data?.tenantId || !data.userId || !conversationId) return;

    const convKey = this.makeConvKey(data.tenantId, conversationId);
    let convMap = this.presenceByConv.get(convKey);
    if (!convMap) {
      convMap = new Map<string, PresenceEntry>();
      this.presenceByConv.set(convKey, convMap);
    }

    const fullName = data.fullName || data.email || 'Agen';
    const existing = convMap.get(data.userId);
    if (existing) {
      existing.isTyping = isTyping;
      existing.fullName = fullName;
    } else if (isTyping) {
      convMap.set(data.userId, {
        userId: data.userId,
        fullName,
        socketIds: new Set([client.id]),
        isTyping: true,
      });
    }

    this.broadcastPresence(data.tenantId, conversationId);
    this.emitToTenant(data.tenantId, 'typing:update', {
      conversationId,
      userId: data.userId,
      fullName,
      isTyping,
    });
  }

  private removeSocketPresence(
    tenantId: string,
    conversationId: string,
    userId: string,
    socketId: string,
  ): void {
    const convKey = this.makeConvKey(tenantId, conversationId);
    const convMap = this.presenceByConv.get(convKey);
    if (!convMap) return;

    const entry = convMap.get(userId);
    if (!entry) return;

    entry.socketIds.delete(socketId);
    if (entry.socketIds.size === 0) {
      convMap.delete(userId);
    }
    if (convMap.size === 0) {
      this.presenceByConv.delete(convKey);
    }

    this.broadcastPresence(tenantId, conversationId);
  }

  private broadcastPresence(tenantId: string, conversationId: string): void {
    const convKey = this.makeConvKey(tenantId, conversationId);
    const convMap = this.presenceByConv.get(convKey);
    const viewers: ConversationViewer[] = convMap
      ? Array.from(convMap.values()).map((entry) => ({
          userId: entry.userId,
          fullName: entry.fullName,
          isTyping: entry.isTyping,
        }))
      : [];

    this.emitToTenant(tenantId, 'presence:update', {
      conversationId,
      viewers,
    });
  }

  private makeConvKey(tenantId: string, conversationId: string): string {
    return `${tenantId}:${conversationId}`;
  }

  private async resolveUserFullName(payload: JwtUserPayload): Promise<string> {
    const profileKey = `auth:profile:${payload.sub}`;
    try {
      const cached = await this.redisService.client.get(profileKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { fullName?: string };
        if (parsed.fullName) return parsed.fullName;
      }
    } catch {
      // ignore cache errors
    }

    try {
      const fullName = await this.databaseService.runInTenantTransaction(
        payload.tenantId,
        async (tx) => {
          const [row] = await tx
            .select({ fullName: users.fullName })
            .from(users)
            .where(eq(users.id, payload.sub))
            .limit(1);
          return row?.fullName ?? null;
        },
      );
      if (fullName) {
        await this.redisService.client
          .set(profileKey, JSON.stringify({ fullName }), 'EX', SESSION_CACHE_TTL_SEC)
          .catch(() => null);
        return fullName;
      }
    } catch {
      // fallback to email below
    }

    return payload.email || 'Agen';
  }
}
