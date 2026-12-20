import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  formatPhoneDisplay,
  normalizeInboundIdentifier,
  normalizePhoneE164,
} from '@crm/shared';
import { renderBroadcastMessage } from '../../src/modules/broadcasts/spintax.util';
import {
  buildSegmentWhereSql,
  decodeContactCursor,
  detectCsvDelimiter,
  encodeContactCursor,
  escapeCsvCell,
  parseCsvLine,
  validateSafeWebhookUrl,
} from '../../src/modules/crm/contacts-query.helper';

describe('Contacts Scale & Data Integrity Unit Tests', () => {
  describe('normalizePhoneE164', () => {
    it('normalizes local Indonesian 08xxx to 628xxx', () => {
      const res = normalizePhoneE164('0812-3456-7890');
      assert.equal(res.valid, true);
      assert.equal(res.normalized, '6281234567890');
    });

    it('normalizes +62 with spaces/dashes and typo +6208xxx', () => {
      assert.equal(normalizePhoneE164('+62 812 3456 789').normalized, '628123456789');
      assert.equal(normalizePhoneE164('+6208123456789').normalized, '628123456789');
      assert.equal(normalizePhoneE164('6208123456789').normalized, '628123456789');
    });

    it('normalizes international 0062 prefix and Excel stripped leading zero', () => {
      assert.equal(normalizePhoneE164('006281234567890').normalized, '6281234567890');
      assert.equal(normalizePhoneE164('81234567890').normalized, '6281234567890');
    });

    it('handles Excel scientific notation without precision loss', () => {
      const res = normalizePhoneE164('6.28123456789E+12');
      assert.equal(res.valid, true);
      assert.equal(res.normalized, '6281234567890');

      const numRes = normalizePhoneE164(6281234567890);
      assert.equal(numRes.valid, true);
      assert.equal(numRes.normalized, '6281234567890');
    });

    it('rejects invalid lengths and repeating dummy numbers', () => {
      assert.equal(normalizePhoneE164('12345').valid, false);
      assert.equal(normalizePhoneE164('0000000000').valid, false);
      assert.equal(normalizePhoneE164('628888888888').valid, false);
      assert.equal(normalizePhoneE164('').valid, false);
      assert.equal(normalizePhoneE164(null).valid, false);
    });

    it('preserves synthetic omnichannel identifiers while normalizing WA phones', () => {
      assert.equal(normalizeInboundIdentifier('web_abc-123'), 'web_abc-123');
      assert.equal(normalizeInboundIdentifier('tg_987654'), 'tg_987654');
      assert.equal(normalizeInboundIdentifier('085612345678'), '6285612345678');
      assert.equal(formatPhoneDisplay('6285612345678'), '+6285612345678');
      assert.equal(formatPhoneDisplay('web_abc-123'), 'web_abc-123');
    });
  });

  describe('Cursor pagination encoding/decoding', () => {
    it('round-trips a valid cursor', () => {
      const now = new Date('2026-12-20T10:00:00.000Z');
      const id = '11111111-2222-3333-4444-555555555555';
      const cursor = encodeContactCursor(now, id);
      assert.ok(cursor);
      const decoded = decodeContactCursor(cursor);
      assert.deepEqual(decoded, { ts: now.toISOString(), id });
    });

    it('rejects invalid or tampered cursors', () => {
      assert.equal(decodeContactCursor('not-base64-json'), null);
      assert.equal(
        decodeContactCursor(Buffer.from(JSON.stringify({ ts: 'bad', id: 'nope' })).toString('base64url')),
        null,
      );
      assert.equal(
        decodeContactCursor(
          Buffer.from(JSON.stringify({ ts: '2026-12-20T10:00:00Z', id: 'invalid-uuid' })).toString('base64url'),
        ),
        null,
      );
    });
  });

  describe('validateSafeWebhookUrl (SSRF guard)', () => {
    it('allows empty string and public http/https URLs', () => {
      assert.equal(validateSafeWebhookUrl('').ok, true);
      assert.equal(validateSafeWebhookUrl('https://erp.perusahaan.com/hooks/contacts').ok, true);
    });

    it('blocks localhost, private IPs, metadata endpoints, and non-http protocols', () => {
      assert.equal(validateSafeWebhookUrl('http://localhost:3000/hook').ok, false);
      assert.equal(validateSafeWebhookUrl('http://127.0.0.1/hook').ok, false);
      assert.equal(validateSafeWebhookUrl('http://10.0.0.5/hook').ok, false);
      assert.equal(validateSafeWebhookUrl('http://172.16.0.1/hook').ok, false);
      assert.equal(validateSafeWebhookUrl('http://192.168.1.10/hook').ok, false);
      assert.equal(validateSafeWebhookUrl('http://169.254.169.254/latest/meta-data/').ok, false);
      assert.equal(validateSafeWebhookUrl('file:///etc/passwd').ok, false);
    });
  });

  describe('CSV helpers', () => {
    it('parses quoted commas, escaped quotes, and detects semicolon delimiters', () => {
      assert.equal(detectCsvDelimiter('phone;name;email;tags'), ';');
      assert.deepEqual(
        parseCsvLine('081234567890,"PT Maju, ""Jaya""",budi@toko.id,VIP;Reseller', ','),
        ['081234567890', 'PT Maju, "Jaya"', 'budi@toko.id', 'VIP;Reseller'],
      );
      assert.equal(escapeCsvCell('Bandung, "Barat"'), '"Bandung, ""Barat"""');
    });
  });

  describe('Dynamic Segment SQL builder', () => {
    it('ignores unsafe custom field keys against SQL injection', () => {
      const unsafe = buildSegmentWhereSql(
        [{ field: 'customField:foo\'; DROP TABLE contacts;--', operator: 'eq', value: 'x' }],
        'all',
      );
      assert.equal(unsafe, undefined);

      const safe = buildSegmentWhereSql(
        [
          { field: 'optInBroadcast', operator: 'eq', value: true },
          { field: 'customField:cabang_toko', operator: 'eq', value: 'Bandung' },
        ],
        'all',
      );
      assert.ok(safe);
    });
  });

  describe('Broadcast spintax & custom field personalization', () => {
    it('interpolates email, region, and metadata.customFields variables', () => {
      const text = renderBroadcastMessage(
        'Halo {{name|Kak}}, cabang {{cabang_toko}} ({{region}}), email {{email}}!',
        {
          name: 'Budi',
          phone: '6281234567890',
          custom_attributes: {
            region: 'Jawa Barat',
            email: 'budi@toko.id',
            customFields: {
              cabang_toko: 'Bandung Timur',
            },
          },
        },
        () => 0,
      );
      assert.equal(text, 'Halo Budi, cabang Bandung Timur (Jawa Barat), email budi@toko.id!');
    });
  });

  describe('PostgreSQL query regression guards', () => {
    it('never uses EXISTS subqueries inside FILTER (WHERE ...) in ContactsController', () => {
      const controllerPath = resolve(
        __dirname,
        '../../../src/modules/crm/contacts.controller.ts',
      );
      const src = readFileSync(controllerPath, 'utf8');
      assert.equal(/filter\s*\(\s*where[\s\S]{0,120}buildBlacklistTagExistsSql/i.test(src), false);
      assert.equal(/filter\s*\(\s*where[\s\S]{0,120}buildNoUserGroupSql/i.test(src), false);
    });
  });
});
