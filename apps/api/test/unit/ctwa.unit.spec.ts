import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractCtwaReferralFromWebhook, renderCtwaGreeting } from '@crm/shared';
import {
  buildMetaCapiPayload,
  computeAppSecretProof,
  isMetaTokenExpiredError,
} from '../../src/modules/crm/ctwa-capi.service';

describe('CTWA Referral Attribution & Meta CAPI Unit Tests', () => {
  describe('extractCtwaReferralFromWebhook', () => {
    it('extracts official Meta Cloud API snake_case referral from data.referral', () => {
      const ref = extractCtwaReferralFromWebhook({
        referral: {
          ctwa_clid: 'ARAkLkA8rmzz5m_test_clid',
          source_id: 120208412345670,
          source_url: 'https://fb.me/promo-ramadan',
          source_type: 'ad',
          headline: 'Diskon Ramadan 50%',
          body: 'Klik sekarang untuk promo spesial',
          media_type: 'video',
          video_url: 'https://cdn.example.com/ad.mp4',
        },
      });
      assert.ok(ref);
      assert.equal(ref.ctwaClid, 'ARAkLkA8rmzz5m_test_clid');
      assert.equal(ref.sourceId, '120208412345670');
      assert.equal(ref.sourceUrl, 'https://fb.me/promo-ramadan');
      assert.equal(ref.sourceType, 'ad');
      assert.equal(ref.headline, 'Diskon Ramadan 50%');
      assert.equal(ref.mediaType, 'video');
      assert.equal(ref.mediaUrl, 'https://cdn.example.com/ad.mp4');
    });

    it('extracts Evolution API / Baileys externalAdReply from extendedTextMessage and imageMessage', () => {
      const textAd = extractCtwaReferralFromWebhook({
        message: {
          extendedTextMessage: {
            text: 'Halo saya mau tanya',
            contextInfo: {
              externalAdReply: {
                sourceId: 'ad_9911',
                sourceUrl: 'https://instagram.com/p/xyz',
                title: 'Paket Usaha Hemat',
                body: 'Modal kecil untung besar',
                mediaType: 1,
                thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
                ctwaClid: 'clid_baileys_1',
              },
            },
          },
        },
      });
      assert.ok(textAd);
      assert.equal(textAd.sourceId, 'ad_9911');
      assert.equal(textAd.headline, 'Paket Usaha Hemat');
      assert.equal(textAd.mediaType, '1');
      assert.equal(textAd.ctwaClid, 'clid_baileys_1');

      const imgAd = extractCtwaReferralFromWebhook({
        message: {
          imageMessage: {
            caption: 'Info harga',
            contextInfo: {
              externalAdReply: {
                sourceId: 'ad_img_22',
                title: 'Iklan Gambar',
              },
            },
          },
        },
      });
      assert.ok(imgAd);
      assert.equal(imgAd.sourceId, 'ad_img_22');
      assert.equal(imgAd.headline, 'Iklan Gambar');
    });

    it('extracts referral nested inside data.messages[0].referral', () => {
      const ref = extractCtwaReferralFromWebhook({
        messages: [
          {
            referral: {
              ctwa_clid: 'clid_nested_01',
              source_id: 'src_nested_01',
              headline: 'Nested Ad',
            },
          },
        ],
      });
      assert.ok(ref);
      assert.equal(ref.ctwaClid, 'clid_nested_01');
      assert.equal(ref.sourceId, 'src_nested_01');
    });

    it('returns undefined safely on null, empty, or non-ad payloads', () => {
      assert.equal(extractCtwaReferralFromWebhook(null), undefined);
      assert.equal(extractCtwaReferralFromWebhook(undefined), undefined);
      assert.equal(extractCtwaReferralFromWebhook({}), undefined);
      assert.equal(
        extractCtwaReferralFromWebhook({ message: { conversation: 'Halo biasa' } }),
        undefined,
      );
      assert.equal(
        extractCtwaReferralFromWebhook({ referral: { source_id: '   ' } }),
        undefined,
      );
    });
  });

  describe('renderCtwaGreeting', () => {
    it('interpolates name with fallback, headline, and campaign_name', () => {
      assert.equal(
        renderCtwaGreeting(
          'Halo {{name|Kak}}! Terima kasih sudah klik {{headline}} ({{campaign_name}}).',
          { name: '', headline: 'Promo Lebaran', campaignName: 'Campaign IG' },
        ),
        'Halo Kak! Terima kasih sudah klik Promo Lebaran (Campaign IG).',
      );
    });
  });

  describe('Meta CAPI helpers', () => {
    it('computes deterministic HMAC-SHA256 appsecret_proof', () => {
      const proof1 = computeAppSecretProof('token123', 'secret456');
      const proof2 = computeAppSecretProof('token123', 'secret456');
      assert.equal(proof1.length, 64);
      assert.equal(proof1, proof2);
      assert.notEqual(proof1, computeAppSecretProof('token123', 'different'));
    });

    it('builds valid Meta business_messaging CAPI payload with value and currency', () => {
      const payload = buildMetaCapiPayload({
        eventName: 'Purchase',
        eventId: 'evt-uuid-1',
        eventTimeSec: 1700000000,
        ctwaClid: 'clid_meta_99',
        pageId: '100200300',
        valueAmount: 250000,
        currency: 'idr',
        testEventCode: 'TEST123',
      });

      assert.equal(payload.test_event_code, 'TEST123');
      const entry = (payload.data as Array<Record<string, unknown>>)[0];
      assert.equal(entry.event_name, 'Purchase');
      assert.equal(entry.action_source, 'business_messaging');
      assert.equal(entry.messaging_channel, 'whatsapp');
      assert.equal(entry.event_id, 'evt-uuid-1');
      assert.deepEqual(entry.user_data, {
        ctwa_clid: 'clid_meta_99',
        page_id: '100200300',
      });
      assert.deepEqual(entry.custom_data, {
        value: 250000,
        currency: 'IDR',
      });
    });

    it('detects Meta expired/invalid access token errors accurately', () => {
      assert.equal(isMetaTokenExpiredError(401, {}), true);
      assert.equal(isMetaTokenExpiredError(400, { error: { code: 190 } }), true);
      assert.equal(isMetaTokenExpiredError(400, { error: { code: 102 } }), true);
      assert.equal(isMetaTokenExpiredError(500, { error: { code: 2 } }), false);
      assert.equal(isMetaTokenExpiredError(400, { error: { code: 100 } }), false);
    });
  });
});
