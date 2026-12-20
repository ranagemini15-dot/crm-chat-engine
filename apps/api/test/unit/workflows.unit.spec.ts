import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertSafeOutboundUrl, safeOutboundFetch } from '../../src/common/ssrf-guard.util';
import {
  computeDelayMs,
  normalizeWorkflowSteps,
  WorkflowEngineService,
} from '../../src/modules/ai-bots/workflow-engine.service';

describe('SSRF Guard Hardening', () => {
  it('blocks internal Docker service hosts and metadata IPs', async () => {
    const blocked = [
      'http://crm-api:3001/health',
      'http://crm-web:3000/',
      'http://crm-redis:6379/',
      'http://127.0.0.1:8080/internal',
      'http://169.254.169.254/latest/meta-data/',
      'http://worker:9000/',
    ];

    for (const url of blocked) {
      await assert.rejects(
        () => assertSafeOutboundUrl(url, { allowEnvWhitelist: false }),
        /diblokir/i,
        `Expected URL to be blocked: ${url}`,
      );
    }
  });

  it('strips sensitive auth headers when following cross-origin redirect', async () => {
    const originalFetch = globalThis.fetch;
    const seenHeaders: Array<{ url: string; auth: string | null; apiKey: string | null }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const h = new Headers(init?.headers);
      seenHeaders.push({
        url,
        auth: h.get('authorization'),
        apiKey: h.get('x-api-key'),
      });
      if (url.includes('origin-a')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://93.184.216.34/target' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      const res = await safeOutboundFetch('https://1.1.1.1/origin-a', {
        headers: {
          Authorization: 'Bearer super-secret',
          'X-API-Key': 'secret-key',
        },
        maxRedirects: 2,
      });
      assert.equal(res.status, 200);
      assert.equal(seenHeaders.length, 2);
      assert.equal(seenHeaders[0].auth, 'Bearer super-secret');
      assert.equal(seenHeaders[0].apiKey, 'secret-key');
      assert.equal(seenHeaders[1].auth, null);
      assert.equal(seenHeaders[1].apiKey, null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Workflow Step Helpers', () => {
  it('computes clamped delay durations accurately', () => {
    assert.equal(computeDelayMs({ durationValue: 0, durationUnit: 'minutes' }), 60_000);
    assert.equal(computeDelayMs({ durationValue: 30, durationUnit: 'minutes' }), 30 * 60_000);
    assert.equal(computeDelayMs({ durationValue: 24, durationUnit: 'hours' }), 24 * 3_600_000);
    assert.equal(computeDelayMs({ durationValue: 2, durationUnit: 'days' }), 2 * 86_400_000);
    assert.equal(computeDelayMs({ durationValue: 365, durationUnit: 'days' }), 90 * 86_400_000);
  });

  it('assigns deterministic stepIds including nested then/else branches', () => {
    const normalized = normalizeWorkflowSteps([
      {
        type: 'condition',
        config: { conditionType: 'contact_has_tag', tag: 'VIP' },
        thenActions: [{ type: 'send_whatsapp', config: { message: 'Halo VIP' } }],
        elseActions: [{ type: 'add_tag', config: { tag: 'FollowUp' } }],
      },
    ]);
    assert.equal(normalized[0].stepId, 'step_0');
    assert.equal((normalized[0].thenActions?.[0] as { stepId?: string })?.stepId, 'step_0_then_0');
    assert.equal((normalized[0].elseActions?.[0] as { stepId?: string })?.stepId, 'step_0_else_0');
  });
});

describe('WorkflowEngineService Guardrails', () => {
  function createMockEngine(overrides?: {
    workflows?: Array<Record<string, unknown>>;
    existingStepStatus?: string | null;
    contact?: Record<string, unknown>;
    hasReply?: boolean;
    hasPaidOrder?: boolean;
  }) {
    const sentMessages: Array<Record<string, unknown>> = [];
    const upsertedSteps: Array<Record<string, unknown>> = [];
    const executionUpdates: Array<Record<string, unknown>> = [];
    const enqueuedJobs: Array<Record<string, unknown>> = [];
    const logsInserted: Array<Record<string, unknown>> = [];

    const contactRow = overrides?.contact ?? {
      id: 'ct-1',
      name: 'Budi',
      phone: '6281234567890',
      email: 'budi@example.com',
      tags: ['VIP'],
      leadScore: 80,
      loyaltyTier: 'Gold',
      loyaltyPoints: 500,
      optInBroadcast: true,
      optOutAt: null,
      isActive: true,
      metadata: {},
    };

    const execRow = {
      id: 'exec-1',
      tenantId: 't-1',
      workflowId: 'wf-1',
      contactId: 'ct-1',
      conversationId: 'conv-1',
      channelId: 'ch-1',
      triggerType: 'order_created',
      triggerPayload: { orderId: 'ord-1', orderCode: 'ORD-001' },
      status: 'running',
      currentStepPath: [],
      contextData: { contactName: 'Budi', phone: '6281234567890' },
      executionDepth: 0,
      visitedWorkflowIds: ['wf-1'],
      startedAt: new Date(Date.now() - 60_000),
    };

    const fakeTx = {
      select: (fields?: Record<string, unknown>) => ({
        from: (tbl: unknown) => {
          const isStepTable = fields && 'status' in fields && Object.keys(fields).length === 1;
          const isIdOnly = fields && 'id' in fields && Object.keys(fields).length === 1;
          return {
            innerJoin: () => ({
              where: () => ({
                limit: async () => (overrides?.hasReply ? [{ id: 'msg-reply-1' }] : []),
              }),
            }),
            where: () => {
              const run = async () => {
                if (isStepTable) {
                  return overrides?.existingStepStatus
                    ? [{ status: overrides.existingStepStatus }]
                    : [];
                }
                if (isIdOnly) {
                  return overrides?.hasPaidOrder ? [{ id: 'ord-1' }] : [];
                }
                if (overrides?.workflows && String(tbl).includes('automation_workflows')) {
                  return overrides.workflows;
                }
                return [contactRow];
              };
              return {
                limit: run,
                then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
                  run().then(resolve, reject),
              };
            },
          };
        },
      }),
      insert: () => ({
        values: (val: Record<string, unknown>) => {
          if ('idempotencyKey' in val) {
            upsertedSteps.push(val);
            return {
              onConflictDoUpdate: async () => [],
              onConflictDoNothing: async () => [],
            };
          }
          if ('summary' in val) {
            logsInserted.push(val);
            return Promise.resolve([]);
          }
          return {
            returning: async () => [execRow],
          };
        },
      }),
      update: () => ({
        set: (val: Record<string, unknown>) => {
          executionUpdates.push(val);
          return {
            where: async () => [],
          };
        },
      }),
    };

    const databaseService = {
      runInTenantTransaction: async <T>(_tenantId: string, fn: (tx: unknown) => Promise<T>) =>
        fn(fakeTx),
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  timezone: 'Asia/Jakarta',
                  businessHours: { startHour: 8, endHour: 20 },
                  quotas: {},
                },
              ],
            }),
          }),
        }),
      },
    };

    const channelRouter = {
      sendMessage: async (payload: Record<string, unknown>) => {
        sentMessages.push(payload);
        return { channel: {}, result: {} };
      },
    };

    const handoverService = {
      requestHandover: async () => ({ assignedAgentId: null, assignedAgentName: null }),
    };

    const cryptoService = {
      decrypt: () => '{}',
    };

    const redisService = {
      client: {
        incr: async () => 1,
        expire: async () => 1,
      },
    };

    const logger = {
      setContext: () => undefined,
      warn: () => undefined,
      info: () => undefined,
    };

    const engine = new WorkflowEngineService(
      databaseService as never,
      channelRouter as never,
      handoverService as never,
      cryptoService as never,
      redisService as never,
      logger as never,
    );

    engine.enqueueExecutionResume = async (tenantId, executionId, stepId, scheduledAt, source) => {
      enqueuedJobs.push({ tenantId, executionId, stepId, scheduledAt, source });
    };

    return {
      engine,
      execRow,
      sentMessages,
      upsertedSteps,
      executionUpdates,
      enqueuedJobs,
      logsInserted,
    };
  }

  it('prevents infinite loops via executionDepth limit and visitedWorkflowIds cycle detection', async () => {
    const mock = createMockEngine();
    const resDepth = await mock.engine.evaluateAndRun({
      tenantId: 't-1',
      triggerType: 'tag_added',
      contactId: 'ct-1',
      executionDepth: 3,
      visitedWorkflowIds: ['wf-a', 'wf-b'],
    });
    assert.equal(resDepth.matchedCount, 0);
    assert.equal(mock.sentMessages.length, 0);
  });

  it('parks delay steps persistently in DB with scheduledAt and enqueues resume job', async () => {
    const mock = createMockEngine();
    const wf = {
      id: 'wf-1',
      tenantId: 't-1',
      name: 'Drip 24 Jam',
      actions: [
        { id: 'wait_24h', type: 'delay', config: { durationValue: 24, durationUnit: 'hours' } },
        { id: 'followup_1', type: 'send_whatsapp', config: { message: 'Halo {{name}}' } },
      ],
      exitConditions: [],
      settings: {},
    };

    const outcome = await (mock.engine as unknown as {
      runRemainingSteps: (
        w: unknown,
        e: unknown,
        s: unknown[],
      ) => Promise<{ status: string; handedOver: boolean }>;
    }).runRemainingSteps(
      wf,
      mock.execRow,
      normalizeWorkflowSteps(wf.actions as never),
    );

    assert.equal(outcome.status, 'waiting');
    assert.equal(mock.sentMessages.length, 0);
    assert.equal(mock.enqueuedJobs.length, 1);
    assert.equal(mock.enqueuedJobs[0].stepId, 'wait_24h');
    const waitingUpdate = mock.executionUpdates.find((u) => u.status === 'waiting');
    assert.ok(waitingUpdate, 'Expected workflow_executions to be updated to waiting');
    assert.ok(waitingUpdate.scheduledAt instanceof Date, 'Expected scheduledAt Date to be persisted');
  });

  it('skips duplicate send_whatsapp when idempotency step is already executed', async () => {
    const mock = createMockEngine({ existingStepStatus: 'executed' });
    const wf = {
      id: 'wf-1',
      tenantId: 't-1',
      name: 'Idempotent Drip',
      actions: [{ id: 'msg_1', type: 'send_whatsapp', config: { message: 'Halo {{name}}' } }],
      exitConditions: [],
      settings: {},
    };

    await (mock.engine as unknown as {
      runRemainingSteps: (w: unknown, e: unknown, s: unknown[]) => Promise<{ status: string }>;
    }).runRemainingSteps(wf, mock.execRow, normalizeWorkflowSteps(wf.actions as never));

    assert.equal(mock.sentMessages.length, 0);
  });

  it('exits automatically without sending message when on_contact_reply condition is met', async () => {
    const mock = createMockEngine({ hasReply: true });
    const wf = {
      id: 'wf-1',
      tenantId: 't-1',
      name: 'Auto-Stop on Reply',
      actions: [{ id: 'msg_1', type: 'send_whatsapp', config: { message: 'Tagihan Anda' } }],
      exitConditions: [{ type: 'on_contact_reply' }],
      settings: {},
    };

    const outcome = await (mock.engine as unknown as {
      runRemainingSteps: (w: unknown, e: unknown, s: unknown[]) => Promise<{ status: string }>;
    }).runRemainingSteps(wf, mock.execRow, normalizeWorkflowSteps(wf.actions as never));

    assert.equal(outcome.status, 'exited');
    assert.equal(mock.sentMessages.length, 0);
    assert.ok(mock.upsertedSteps.some((s) => s.status === 'exited'));
  });

  it('exits automatically without sending billing message when on_order_paid is met', async () => {
    const mock = createMockEngine({ hasPaidOrder: true });
    const wf = {
      id: 'wf-1',
      tenantId: 't-1',
      name: 'Auto-Stop on Paid',
      actions: [{ id: 'msg_1', type: 'send_whatsapp', config: { message: 'Segera bayar ya' } }],
      exitConditions: [{ type: 'on_order_paid' }],
      settings: {},
    };

    const outcome = await (mock.engine as unknown as {
      runRemainingSteps: (w: unknown, e: unknown, s: unknown[]) => Promise<{ status: string }>;
    }).runRemainingSteps(wf, mock.execRow, normalizeWorkflowSteps(wf.actions as never));

    assert.equal(outcome.status, 'exited');
    assert.equal(mock.sentMessages.length, 0);
  });

  it('skips send_whatsapp when contact has opted out', async () => {
    const mock = createMockEngine({
      contact: {
        id: 'ct-1',
        name: 'Ani',
        phone: '6281234567891',
        tags: [],
        optInBroadcast: false,
        optOutAt: new Date(),
        isActive: true,
        metadata: {},
      },
    });
    const wf = {
      id: 'wf-1',
      tenantId: 't-1',
      name: 'Opt-out Guard',
      actions: [{ id: 'msg_1', type: 'send_whatsapp', config: { message: 'Promo!' } }],
      exitConditions: [],
      settings: {},
    };

    await (mock.engine as unknown as {
      runRemainingSteps: (w: unknown, e: unknown, s: unknown[]) => Promise<{ status: string }>;
    }).runRemainingSteps(wf, mock.execRow, normalizeWorkflowSteps(wf.actions as never));

    assert.equal(mock.sentMessages.length, 0);
    assert.ok(mock.upsertedSteps.some((s) => s.status === 'skipped'));
  });
});
