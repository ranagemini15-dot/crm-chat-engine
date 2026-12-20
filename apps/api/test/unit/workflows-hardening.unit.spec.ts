import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertSafeOutboundUrl } from '../../src/common/ssrf-guard.util';
import {
  adjustToBusinessHours,
  isWithinBusinessHours,
} from '../../src/modules/ai-bots/business-hours.util';
import { validateWorkflowDefinition } from '../../src/modules/ai-bots/workflow-validator.util';

describe('Workflow Graph Validator & Anti-Loop', () => {
  it('flags empty condition branches and missing WhatsApp message content', () => {
    const res = validateWorkflowDefinition({
      triggerType: 'order_created',
      actions: [
        {
          id: 'cond_1',
          type: 'condition',
          config: { conditionType: 'contact_has_tag', tag: 'VIP' },
          thenActions: [],
          elseActions: [],
        },
        {
          id: 'wa_1',
          type: 'send_whatsapp',
          config: { mode: 'text', message: '   ' },
        },
      ],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'EMPTY_CONDITION_BRANCHES'));
    assert.ok(res.errors.some((e) => e.code === 'WA_MISSING_MESSAGE'));
  });

  it('detects direct self-loop on tag_added -> add_tag with same tag', () => {
    const res = validateWorkflowDefinition({
      triggerType: 'tag_added',
      triggerConfig: { tag: 'Prospek' },
      actions: [{ id: 't1', type: 'add_tag', config: { tag: 'prospek' } }],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'SELF_LOOP_TAG'));
  });

  it('detects cross-workflow infinite cycle (A -> B -> A) without delay', () => {
    const existingActive = [
      {
        id: 'wf-b',
        name: 'Workflow B',
        triggerType: 'tag_added',
        triggerConfig: { tag: 'Stage-B' },
        actions: [{ type: 'add_tag' as const, config: { tag: 'Stage-A' } }],
      },
    ];
    const res = validateWorkflowDefinition(
      {
        id: 'wf-a',
        name: 'Workflow A',
        triggerType: 'tag_added',
        triggerConfig: { tag: 'Stage-A' },
        actions: [{ id: 'a1', type: 'add_tag', config: { tag: 'Stage-B' } }],
      },
      existingActive,
    );
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'CROSS_WORKFLOW_CYCLE'));
  });

  it('passes valid follow-up sequence with delay and exit condition', () => {
    const res = validateWorkflowDefinition({
      triggerType: 'abandoned_cart',
      triggerConfig: { minOrderAmount: 50000 },
      actions: [
        { id: 'd1', type: 'delay', config: { durationValue: 2, durationUnit: 'hours' } },
        { id: 'w1', type: 'send_whatsapp', config: { mode: 'text', message: 'Halo {{name}}' } },
      ],
      exitConditions: [{ type: 'on_order_paid' }, { type: 'on_contact_reply' }],
    });
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
  });

  it('rejects invalid no_reply_timeout below 15 minutes', () => {
    const res = validateWorkflowDefinition({
      triggerType: 'no_reply_timeout',
      triggerConfig: { timeoutMinutes: 5 },
      actions: [{ id: 'w1', type: 'send_whatsapp', config: { message: 'Halo' } }],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.code === 'INVALID_TIMEOUT'));
  });
});

describe('Business Hours & Quiet Hours Window', () => {
  it('shifts Saturday night timestamp past weekend to Monday opening hour (workDays Mon-Fri)', () => {
    // 2026-12-19 is Saturday; 21:00 WIB = 14:00 UTC
    const saturdayNight = new Date('2026-12-19T14:00:00Z');
    const workDays = [1, 2, 3, 4, 5];
    assert.equal(
      isWithinBusinessHours(saturdayNight, 'Asia/Jakarta', 9, 18, workDays),
      false,
    );
    const adjusted = adjustToBusinessHours(saturdayNight, 'Asia/Jakarta', 9, 18, workDays);
    assert.equal(isWithinBusinessHours(adjusted, 'Asia/Jakarta', 9, 18, workDays), true);
    assert.ok(adjusted.getTime() > saturdayNight.getTime());
    // Monday 2026-12-21 in WIB should have local date 21
    const wibDay = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
    }).format(adjusted);
    assert.equal(wibDay, '21');
  });

  it('falls back safely to Asia/Jakarta when given invalid timezone', () => {
    const dt = new Date('2026-12-21T03:00:00Z'); // 10:00 WIB (Monday)
    assert.equal(isWithinBusinessHours(dt, 'Invalid/TZ', 8, 20), true);
    const adjusted = adjustToBusinessHours(dt, 'Invalid/TZ', 8, 20);
    assert.equal(adjusted.getTime(), dt.getTime());
  });
});

describe('SSRF Guard Additional Hardening', () => {
  it('blocks Docker single-label hosts, restricted ports, URL credentials, and IPv6 NAT64', async () => {
    const blocked = [
      'http://crm-redis:6379/',
      'http://my-internal-svc/hook',
      'http://127.0.0.1/test',
      'http://169.254.169.254/latest',
      'http://user:pass@1.1.1.1/hook',
      'http://1.1.1.1:5432/pg',
      'http://[64:ff9b::7f00:1]/',
      'http://[::ffff:7f00:1]/',
    ];

    for (const url of blocked) {
      await assert.rejects(
        () => assertSafeOutboundUrl(url, { allowEnvWhitelist: false }),
        /diblokir|tidak diizinkan/i,
        `Expected URL to be blocked: ${url}`,
      );
    }
  });
});
