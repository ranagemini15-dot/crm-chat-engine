import {
  Body,
  Controller,
  Headers,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { parseFlowToken } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { waFlowMetaConfigs, waFlows } from '../../database/schema';
import {
  decryptMetaFlowRequest,
  encryptMetaFlowResponse,
  MetaFlowDecryptionError,
  verifyMetaHubSignature256,
  type EncryptedMetaFlowPayload,
} from './meta-flow-crypto.util';

const EXCHANGE_TIMEOUT_MS = 4500;

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@Controller('webhooks/meta-flows')
export class MetaFlowExchangeController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MetaFlowExchangeController.name);
  }

  @Post(':endpointToken')
  async handleDataExchange(
    @Param('endpointToken') endpointToken: string,
    @Headers('x-hub-signature-256') signatureHeader: string | undefined,
    @Body() body: EncryptedMetaFlowPayload,
    @Req() req: RawBodyRequest,
    @Res() res: Response,
  ): Promise<void> {
    if (!endpointToken || endpointToken.length < 16) {
      res.status(404).type('text/plain').send('Endpoint not found');
      return;
    }

    // 1. Resolve tenant config via SECURITY DEFINER function
    const resolved = await this.databaseService.db
      .execute<{
        tenant_id: string;
        config_id: string;
        encrypted_app_secret: string | null;
        encrypted_private_key: string | null;
        encrypted_private_key_passphrase: string | null;
        is_enabled: boolean;
      }>(sql`SELECT * FROM resolve_wa_flow_meta_endpoint(${endpointToken})`)
      .then((r) => r.rows[0]);

    if (!resolved || !resolved.is_enabled) {
      res.status(404).type('text/plain').send('Meta Flow endpoint inactive');
      return;
    }

    // 2. Verify HMAC-SHA256 signature (X-Hub-Signature-256) BEFORE decrypting payload
    const appSecret = resolved.encrypted_app_secret
      ? this.cryptoService.decrypt(resolved.encrypted_app_secret)
      : this.configService.get<string>('META_FLOW_APP_SECRET', '');

    if (appSecret) {
      const rawBuf = req.rawBody ?? Buffer.from(JSON.stringify(body ?? {}), 'utf8');
      const sigOk = verifyMetaHubSignature256(rawBuf, signatureHeader, appSecret);
      if (!sigOk) {
        this.logger.warn(
          { tenantId: resolved.tenant_id },
          'Meta Flow Data Exchange rejected: invalid X-Hub-Signature-256',
        );
        // Official Meta status code for signature validation failure
        res.status(432).type('text/plain').send('Invalid signature');
        return;
      }
    }

    if (!resolved.encrypted_private_key) {
      res.status(421).type('text/plain').send('RSA private key not configured');
      return;
    }

    // 3. Decrypt RSA-OAEP + AES-128-GCM payload
    let privateKeyPem: string;
    let passphrase: string | undefined;
    try {
      privateKeyPem = this.cryptoService.decrypt(resolved.encrypted_private_key);
      passphrase = resolved.encrypted_private_key_passphrase
        ? this.cryptoService.decrypt(resolved.encrypted_private_key_passphrase)
        : undefined;
    } catch {
      res.status(421).type('text/plain').send('Failed to load private key');
      return;
    }

    let decrypted: ReturnType<typeof decryptMetaFlowRequest>;
    try {
      decrypted = decryptMetaFlowRequest(body, privateKeyPem, passphrase);
    } catch (err) {
      if (err instanceof MetaFlowDecryptionError) {
        this.logger.warn(
          { tenantId: resolved.tenant_id, reason: err.message },
          'Meta Flow Data Exchange decryption failed (returning HTTP 421)',
        );
        res.status(421).type('text/plain').send('Failed to decrypt payload');
        return;
      }
      res.status(421).type('text/plain').send('Decryption error');
      return;
    }

    // 4. Process action inside strict <4.5s timeout budget for Meta SLA
    const reqVersion = String(decrypted.decryptedBody.version ?? '3.0');
    const action = String(decrypted.decryptedBody.action ?? '').toLowerCase();

    try {
      const responsePayload = await Promise.race<Record<string, unknown>>([
        this.processAction(resolved.tenant_id, resolved.config_id, decrypted.decryptedBody, reqVersion, action),
        new Promise<Record<string, unknown>>((_, reject) =>
          setTimeout(() => reject(new Error('exchange_timeout')), EXCHANGE_TIMEOUT_MS),
        ),
      ]);

      const encryptedResponse = encryptMetaFlowResponse(
        responsePayload,
        decrypted.aesKeyBuffer,
        decrypted.initialVectorBuffer,
      );
      res.status(200).type('text/plain').send(encryptedResponse);
    } catch (err) {
      this.logger.warn(
        {
          tenantId: resolved.tenant_id,
          action,
          err: err instanceof Error ? err.message : 'exchange_error',
        },
        'Meta Flow Data Exchange action failed or timed out',
      );
      const fallback = encryptMetaFlowResponse(
        {
          version: reqVersion,
          data: {
            error_message: 'Server sedang sibuk. Silakan coba kembali beberapa saat lagi.',
          },
        },
        decrypted.aesKeyBuffer,
        decrypted.initialVectorBuffer,
      );
      res.status(200).type('text/plain').send(fallback);
    }
  }

  private async processAction(
    tenantId: string,
    configId: string,
    payload: Record<string, unknown>,
    version: string,
    action: string,
  ): Promise<Record<string, unknown>> {
    // Health check ping required by Meta
    if (action === 'ping') {
      void this.databaseService
        .runInTenantTransaction(tenantId, async (tx) =>
          tx
            .update(waFlowMetaConfigs)
            .set({ lastPingAt: new Date(), updatedAt: new Date() })
            .where(eq(waFlowMetaConfigs.id, configId)),
        )
        .catch(() => undefined);
      return {
        version,
        data: { status: 'active' },
      };
    }

    const flowToken = typeof payload.flow_token === 'string' ? payload.flow_token : undefined;
    const parsedToken = parseFlowToken(flowToken);
    const currentScreen = typeof payload.screen === 'string' ? payload.screen : undefined;
    const data =
      payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? (payload.data as Record<string, unknown>)
        : {};

    let flowJson: Record<string, unknown> | null = null;
    if (parsedToken) {
      const flowRow = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        const [row] = await tx
          .select({ flowJson: waFlows.flowJson })
          .from(waFlows)
          .where(and(eq(waFlows.id, parsedToken.flowId), isNull(waFlows.deletedAt)))
          .limit(1);
        return row;
      });
      flowJson = flowRow?.flowJson ?? null;
    }

    const screens = Array.isArray(flowJson?.screens)
      ? (flowJson!.screens as Array<Record<string, unknown>>)
      : [];
    const routingModel =
      flowJson?.routing_model && typeof flowJson.routing_model === 'object'
        ? (flowJson.routing_model as Record<string, string[]>)
        : {};

    if (action === 'init') {
      const firstScreenId =
        (screens[0] && typeof screens[0].id === 'string' ? screens[0].id : null) ?? 'FORM_SCREEN';
      return {
        version,
        screen: firstScreenId,
        data,
      };
    }

    if (action === 'back') {
      return {
        version,
        screen: currentScreen || (typeof screens[0]?.id === 'string' ? screens[0].id : 'FORM_SCREEN'),
        data,
      };
    }

    if (action === 'data_exchange') {
      const nextCandidates = currentScreen ? routingModel[currentScreen] : undefined;
      if (Array.isArray(nextCandidates) && nextCandidates.length > 0) {
        return {
          version,
          screen: nextCandidates[0],
          data,
        };
      }

      // No next screen -> complete flow and send response_json back via nfm_reply webhook
      return {
        version,
        screen: 'SUCCESS',
        data: {
          extension_message_response: {
            params: {
              ...(flowToken ? { flow_token: flowToken } : {}),
              ...data,
            },
          },
        },
      };
    }

    return {
      version,
      data: { status: 'active' },
    };
  }
}
