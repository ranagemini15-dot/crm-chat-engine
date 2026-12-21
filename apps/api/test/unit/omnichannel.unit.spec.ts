import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../src/common/crypto.service';
import {
  buildWidgetEmbedScript,
  decryptSecretValue,
  encryptConfigSecrets,
  encryptSecretValue,
  isUuid,
  isValidHexColor,
  maskConfigSecrets,
  mergeConfigPreservingSecrets,
  normalizeAllowedOrigins,
  sanitizeHexColor,
  verifyTelegramWebhookSecret,
} from '../../src/modules/crm/omnichannel.service';

function makeCryptoService(): CryptoService {
  const testKey = 'a1'.repeat(32); // 64 hex chars (32 bytes)
  const config = new ConfigService({ APP_ENCRYPTION_KEY: testKey });
  return new CryptoService(config);
}

describe('Omnichannel Service Hardening Unit Tests', () => {
  describe('AES-256-GCM Secret Encryption & Backward Compatibility', () => {
    it('encrypts secrets with enc: prefix and decrypts back accurately', () => {
      const crypto = makeCryptoService();
      const raw = '1234567890:ABCdefGHIjklMNOpqrsTUVwxyz12345';
      const encrypted = encryptSecretValue(crypto, raw);

      assert.ok(encrypted.startsWith('enc:'));
      assert.notEqual(encrypted, raw);
      assert.equal(decryptSecretValue(crypto, encrypted), raw);
    });

    it('keeps already-encrypted values untouched on double-encrypt', () => {
      const crypto = makeCryptoService();
      const encryptedOnce = encryptSecretValue(crypto, 'secret-token-value');
      const encryptedTwice = encryptSecretValue(crypto, encryptedOnce);
      assert.equal(encryptedTwice, encryptedOnce);
    });

    it('supports legacy plaintext values without enc: prefix', () => {
      const crypto = makeCryptoService();
      const legacy = '987654321:LegacyPlaintextBotTokenXYZ';
      assert.equal(decryptSecretValue(crypto, legacy), legacy);
    });

    it('masks secrets and omits webhookSecret from exposed config', () => {
      const crypto = makeCryptoService();
      const encryptedConfig = encryptConfigSecrets(crypto, {
        botToken: '1234567890:ABCdefGHIjklMNOpqrsTUVwxyz12345',
        webhookSecret: 'super-secret-webhook-token-123',
        customLabel: 'CS Utama',
      });

      const masked = maskConfigSecrets(crypto, encryptedConfig);
      assert.equal(masked.customLabel, 'CS Utama');
      assert.equal(masked.botToken, '1234••••2345');
      assert.equal('webhookSecret' in masked, false);
    });
  });

  describe('Safe Config Merge on Update', () => {
    it('preserves existing encrypted secret when incoming value is empty or masked', () => {
      const crypto = makeCryptoService();
      const originalToken = '1234567890:ABCdefGHIjklMNOpqrsTUVwxyz12345';
      const existing = encryptConfigSecrets(crypto, {
        botToken: originalToken,
        webhookSecret: 'wh-secret-keep-me',
      });

      const mergedMasked = mergeConfigPreservingSecrets(crypto, existing, {
        botToken: '1234••••2345',
        webhookSecret: 'attacker-override',
      });
      assert.equal(decryptSecretValue(crypto, String(mergedMasked.botToken)), originalToken);
      assert.equal(
        decryptSecretValue(crypto, String(mergedMasked.webhookSecret)),
        'wh-secret-keep-me',
      );

      const mergedEmpty = mergeConfigPreservingSecrets(crypto, existing, {
        botToken: '   ',
      });
      assert.equal(decryptSecretValue(crypto, String(mergedEmpty.botToken)), originalToken);
    });

    it('encrypts new plaintext secret when updated', () => {
      const crypto = makeCryptoService();
      const existing = encryptConfigSecrets(crypto, {
        botToken: '1234567890:OLDtokenOLDtokenOLDtoken12345',
      });
      const nextToken = '9999999999:NEWtokenNEWtokenNEWtoken67890';
      const merged = mergeConfigPreservingSecrets(crypto, existing, {
        botToken: nextToken,
      });

      assert.ok(String(merged.botToken).startsWith('enc:'));
      assert.equal(decryptSecretValue(crypto, String(merged.botToken)), nextToken);
    });
  });

  describe('Widget Embed Script Anti-XSS & Color Sanitization', () => {
    it('validates and sanitizes CSS hex colors safely', () => {
      assert.equal(isValidHexColor('#059669'), true);
      assert.equal(isValidHexColor('#2563EB'), true);
      assert.equal(isValidHexColor('red;background:url(x)'), false);
      assert.equal(sanitizeHexColor('#123456'), '#123456');
      assert.equal(sanitizeHexColor('javascript:alert(1)', '#059669'), '#059669');
      assert.equal(sanitizeHexColor(null, '#059669'), '#059669');
    });

    it('neutralizes XSS payloads and avoids innerHTML completely', () => {
      const script = buildWidgetEmbedScript({
        key: 'wc_test12345',
        apiBase: 'https://crm.example.com/api/v1/widget',
        color: 'red;position:fixed;background:url(evil)',
        title: '<img src=x onerror=alert(1)>',
        greeting: '<script>alert("xss")</script>',
      });

      assert.equal(script.includes('innerHTML'), false);
      assert.equal(script.includes('background:url(evil)'), false);
      assert.ok(script.includes('"#059669"'));
      assert.ok(script.includes('document.hidden'));
      assert.ok(script.includes('textContent=TITLE'));
      assert.ok(script.includes('textContent=GREETING'));
    });
  });

  describe('UUID, Origins & Telegram Webhook Secret Verification', () => {
    it('validates UUID format correctly', () => {
      assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
      assert.equal(isUuid('not-a-uuid'), false);
      assert.equal(isUuid('12345'), false);
    });

    it('normalizes and deduplicates allowed origins', () => {
      const origins = normalizeAllowedOrigins(
        'https://toko.com/produk, https://toko.com/kontak\nhttp://localhost:3000\nftp://invalid.com\nnot-a-url',
      );
      assert.deepEqual(origins, ['https://toko.com', 'http://localhost:3000']);
    });

    it('verifies Telegram secret token with timing-safe comparison and legacy fallback', () => {
      const crypto = makeCryptoService();
      const encryptedConfig = encryptConfigSecrets(crypto, {
        webhookSecret: 'tg-secret-value-abc123',
      });

      assert.equal(
        verifyTelegramWebhookSecret(crypto, encryptedConfig, 'tg-secret-value-abc123'),
        true,
      );
      assert.equal(
        verifyTelegramWebhookSecret(crypto, encryptedConfig, 'wrong-secret'),
        false,
      );
      assert.equal(verifyTelegramWebhookSecret(crypto, encryptedConfig, undefined), false);
      assert.equal(verifyTelegramWebhookSecret(crypto, {}, undefined), true);
    });
  });
});
