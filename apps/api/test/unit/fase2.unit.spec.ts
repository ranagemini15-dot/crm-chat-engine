import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CampaignStatus,
  ChannelStatus,
  EngineType,
  RoutingPurpose,
} from '@crm/shared';
import { computeCampaignFinalStatus } from '../../src/modules/broadcasts/campaign-status.util';
import { renderBroadcastMessage } from '../../src/modules/broadcasts/spintax.util';
import { ChannelRouterService } from '../../src/modules/messaging/channel-router.service';
import { CtaFallbackTransformer } from '../../src/modules/messaging/cta-fallback.transformer';

describe('Phase 2 Unit Tests', () => {
  describe('CtaFallbackTransformer', () => {
    const fakeRedis = { client: { set: async () => 'OK' } } as never;
    const transformer = new CtaFallbackTransformer(fakeRedis);

    it('transforms cta_url with tracked shortlink and linkPreview=true, cta_copy, cta_call, and NUMBERED_TEXT quick_reply', () => {
      const result = transformer.transform({
        text: 'Promo spesial hari ini!',
        mode: 'NUMBERED_TEXT',
        shortlinkBaseUrl: 'https://go.example.com',
        broadcastLogId: '11111111-1111-1111-1111-111111111111',
        ctas: [
          { id: 'act_buy', type: 'cta_url', label: 'Beli Sekarang', url: 'https://shop.example.com' },
          { id: 'act_promo', type: 'cta_copy', label: 'Kode Promo', copyCode: 'HEMAT20' },
          { id: 'act_call', type: 'cta_call', label: 'Hubungi CS', phoneNumber: '+62 812-3456-7890' },
          { id: 'act_yes', type: 'quick_reply', label: 'Saya Tertarik' },
          { id: 'act_no', type: 'quick_reply', label: 'Nanti Dulu' },
        ],
      });

      assert.equal(result.linkPreview, true);
      assert.match(
        result.text,
        /https:\/\/go\.example\.com\/c\/11111111-1111-1111-1111-111111111111\?a=act_buy/,
      );
      assert.match(result.text, /`HEMAT20`/);
      assert.match(result.text, /https:\/\/wa\.me\/6281234567890/);
      assert.match(result.text, /1\. Saya Tertarik/);
      assert.match(result.text, /2\. Nanti Dulu/);
      assert.deepEqual(result.replyMapping, {
        '1': 'act_yes',
        '2': 'act_no',
      });
    });

    it('transforms quick_reply into POLL payload when mode is POLL', () => {
      const result = transformer.transform({
        text: 'Pilih layanan:',
        mode: 'POLL',
        shortlinkBaseUrl: 'https://go.example.com',
        ctas: [
          { id: 'opt_sales', type: 'quick_reply', label: 'Tanya Sales' },
          { id: 'opt_cs', type: 'quick_reply', label: 'Bantuan CS' },
        ],
      });

      assert.ok(result.poll);
      assert.deepEqual(result.poll.values, ['Tanya Sales', 'Bantuan CS']);
      assert.deepEqual(result.replyMapping, {
        'Tanya Sales': 'opt_sales',
        'Bantuan CS': 'opt_cs',
      });
    });
  });

  describe('SpintaxUtil', () => {
    it('renders spintax and interpolates {{name}} and {{custom_attributes.*}}', () => {
      const rendered = renderBroadcastMessage(
        '{Halo|Hai} {{name}}, pesanan {{custom_attributes.order_id}} siap!',
        {
          name: 'Budi',
          custom_attributes: { order_id: 'INV-009' },
        },
        () => 0, // always picks first spintax option
      );

      assert.equal(rendered, 'Halo Budi, pesanan INV-009 siap!');
    });
  });

  describe('CampaignStatusUtil', () => {
    it('returns failed when sentCount is 0', () => {
      assert.equal(
        computeCampaignFinalStatus({ totalTargets: 10, sentCount: 0, failedCount: 10 }),
        CampaignStatus.FAILED,
      );
    });

    it('returns completed_with_errors when both sent and failed > 0', () => {
      assert.equal(
        computeCampaignFinalStatus({ totalTargets: 10, sentCount: 7, failedCount: 3 }),
        CampaignStatus.COMPLETED_WITH_ERRORS,
      );
    });

    it('returns completed only when sent > 0 and failed === 0', () => {
      assert.equal(
        computeCampaignFinalStatus({ totalTargets: 10, sentCount: 10, failedCount: 0 }),
        CampaignStatus.COMPLETED,
      );
    });
  });

  describe('ChannelRouterService', () => {
    const cloudChannel = {
      id: 'ch-cloud',
      tenantId: 't-1',
      name: 'Cloud',
      phoneNumber: '628111',
      instanceName: 't_t001_cloud',
      engineType: EngineType.WHATSAPP_CLOUD,
      numberKey: 'nk_cloud',
      webhookForwardUrl: null,
      delayConfig: null,
      poolGroup: null,
      warmupDailyLimit: 1000,
      status: ChannelStatus.CONNECTED,
      encryptedCredentials: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const baileys1 = {
      ...cloudChannel,
      id: 'ch-b1',
      name: 'Baileys 1',
      instanceName: 't_t001_b1',
      engineType: EngineType.WHATSAPP_BAILEYS,
      numberKey: 'nk_b1',
      warmupDailyLimit: 50,
    };

    const baileys2 = {
      ...baileys1,
      id: 'ch-b2',
      name: 'Baileys 2',
      instanceName: 't_t001_b2',
      numberKey: 'nk_b2',
    };

    function createRouter(channels: typeof cloudChannel[], allowBaileysFallback = 'false') {
      let rr = 0;
      const fakeDb = {
        runInTenantTransaction: async (_tid: string, fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            select: () => ({
              from: () => ({
                where: async () => channels,
              }),
            }),
          }),
      };
      const fakeRedis = {
        client: {
          get: async () => '0',
          incr: async () => ++rr,
        },
      };
      const fakeConfig = {
        get: (key: string, def?: string) =>
          key === 'ALLOW_BAILEYS_BROADCAST_FALLBACK' ? allowBaileysFallback : def,
      };
      const fakeLogger = { setContext: () => undefined };

      return new ChannelRouterService(
        fakeDb as never,
        fakeRedis as never,
        {} as never,
        {} as never,
        fakeConfig as never,
        fakeLogger as never,
      );
    }

    it('rejects TRANSACTIONAL_OTP if no WHATSAPP_CLOUD channel is connected', async () => {
      const router = createRouter([baileys1]);
      await assert.rejects(
        () => router.selectChannel('t-1', RoutingPurpose.TRANSACTIONAL_OTP),
        /Cloud API/,
      );
    });

    it('prioritizes WHATSAPP_CLOUD for MARKETING_BROADCAST', async () => {
      const router = createRouter([baileys1, cloudChannel]);
      const selected = await router.selectChannel('t-1', RoutingPurpose.MARKETING_BROADCAST);
      assert.equal(selected.id, 'ch-cloud');
    });

    it('rotates Baileys channels round-robin for SALES_CONVERSATION', async () => {
      const router = createRouter([baileys1, baileys2, cloudChannel]);
      const first = await router.selectChannel('t-1', RoutingPurpose.SALES_CONVERSATION);
      const second = await router.selectChannel('t-1', RoutingPurpose.SALES_CONVERSATION);
      assert.equal(first.id, 'ch-b1');
      assert.equal(second.id, 'ch-b2');
    });
  });
});
