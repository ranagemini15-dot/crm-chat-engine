import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  buildFlowToken,
  extractNfmReplyFromWebhook,
  generateMetaFlowJsonFromSteps,
  parseFlowToken,
  validateMetaFlowJson,
} from '@crm/shared';
import {
  decryptMetaFlowRequest,
  decryptMetaFlowResponseForTest,
  encryptMetaFlowRequestForTest,
  encryptMetaFlowResponse,
  generateMetaFlowRsaKeyPair,
  MetaFlowDecryptionError,
  verifyMetaHubSignature256,
} from '../../src/modules/ai-bots/meta-flow-crypto.util';

describe('WhatsApp Flows Meta Cryptography & Protocol', () => {
  it('1. Memverifikasi X-Hub-Signature-256 HMAC-SHA256 valid dan menolak body/secret salah', () => {
    const secret = 'meta_app_secret_test_12345';
    const rawBody = Buffer.from(JSON.stringify({ encrypted_flow_data: 'abc' }), 'utf8');
    const validSig =
      'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    assert.equal(verifyMetaHubSignature256(rawBody, validSig, secret), true);
    assert.equal(
      verifyMetaHubSignature256(Buffer.from('{"encrypted_flow_data":"tampered"}'), validSig, secret),
      false,
    );
    assert.equal(verifyMetaHubSignature256(rawBody, validSig, 'wrong_secret'), false);
    assert.equal(verifyMetaHubSignature256(rawBody, validSig.replace('sha256=', ''), secret), false);
    assert.equal(verifyMetaHubSignature256(rawBody, undefined, secret), false);
  });

  it('2. Round-trip RSA-2048 OAEP (SHA-256) + AES-128-GCM + flipped IV untuk ping health check', () => {
    const { publicKeyPem, privateKeyPem } = generateMetaFlowRsaKeyPair();
    const encryptedReq = encryptMetaFlowRequestForTest(
      { version: '3.0', action: 'ping' },
      publicKeyPem,
    );

    const decrypted = decryptMetaFlowRequest(encryptedReq.body, privateKeyPem);
    assert.equal(decrypted.decryptedBody.action, 'ping');
    assert.equal(decrypted.decryptedBody.version, '3.0');

    const encryptedResp = encryptMetaFlowResponse(
      { version: '3.0', data: { status: 'active' } },
      decrypted.aesKeyBuffer,
      decrypted.initialVectorBuffer,
    );
    const decodedResp = decryptMetaFlowResponseForTest(
      encryptedResp,
      encryptedReq.aesKeyBuffer,
      encryptedReq.initialVectorBuffer,
    );
    assert.deepEqual(decodedResp, { version: '3.0', data: { status: 'active' } });
  });

  it('3. Private key salah melempar MetaFlowDecryptionError (mapping HTTP 421)', () => {
    const pairA = generateMetaFlowRsaKeyPair();
    const pairB = generateMetaFlowRsaKeyPair();
    const encryptedReq = encryptMetaFlowRequestForTest(
      { version: '3.0', action: 'ping' },
      pairA.publicKeyPem,
    );

    assert.throws(
      () => decryptMetaFlowRequest(encryptedReq.body, pairB.privateKeyPem),
      (err: unknown) => err instanceof MetaFlowDecryptionError,
    );
  });

  it('4. generateMetaFlowJsonFromSteps menghasilkan skema Flow JSON valid sesuai aturan Meta', () => {
    const json = generateMetaFlowJsonFromSteps({
      flowName: 'Formulir Pemesanan',
      steps: [
        { key: 'nama', label: 'Nama Lengkap', fieldType: 'text', required: true },
        {
          key: 'paket',
          label: 'Pilih Paket',
          fieldType: 'select',
          options: ['Reguler', 'Hemat', 'Reseller'],
          required: true,
        },
        { key: 'tgl', label: 'Tanggal Kirim', fieldType: 'date', required: false },
        { key: 'tag_auto', label: 'Tag Otomatis', fieldType: 'update_contact', required: false },
      ],
    });

    const validation = validateMetaFlowJson(json);
    assert.equal(validation.valid, true);
    assert.equal(validation.errors.length, 0);
    assert.equal(validation.screenCount, 1);
    assert.deepEqual(validation.terminalScreens, ['FORM_SCREEN']);
  });

  it('5. validateMetaFlowJson menolak screen lowercase/duplikat, tanpa terminal, dan routing_model rusak', () => {
    const badJson = {
      version: '6.0',
      data_api_version: '2.0',
      routing_model: {
        NON_EXISTENT: ['ALSO_MISSING'],
      },
      screens: [
        {
          id: 'lowercase_id',
          title: 'Bad',
          layout: { type: 'SingleColumnLayout', children: [{ type: 'TextSubheading', text: 'Hi' }] },
        },
        {
          id: 'FORM_SCREEN',
          title: 'Dup',
          layout: { type: 'SingleColumnLayout', children: [{ type: 'TextSubheading', text: '1' }] },
        },
        {
          id: 'FORM_SCREEN',
          title: 'Dup 2',
          layout: { type: 'SingleColumnLayout', children: [{ type: 'TextSubheading', text: '2' }] },
        },
      ],
    };

    const result = validateMetaFlowJson(badJson);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.path === 'data_api_version'));
    assert.ok(result.errors.some((e) => e.message.includes('huruf kapital')));
    assert.ok(result.errors.some((e) => e.message.includes('duplikat')));
    assert.ok(result.errors.some((e) => e.message.includes('terminal')));
    assert.ok(result.errors.some((e) => e.path.startsWith('routing_model.')));
  });

  it('6. extractNfmReplyFromWebhook mem-parsing format resmi Meta Cloud API & flow_token', () => {
    const payload = {
      interactive: {
        type: 'nfm_reply',
        nfm_reply: {
          response_json: JSON.stringify({
            flow_token: 'wf:11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222:abcd1234',
            nama: 'Budi Santoso',
            paket: 'Hemat',
          }),
        },
      },
    };

    const parsed = extractNfmReplyFromWebhook(payload);
    assert.ok(parsed);
    assert.equal(parsed.sourceFormat, 'cloud_api');
    assert.equal(parsed.responseJson.nama, 'Budi Santoso');
    assert.equal(parsed.responseJson.paket, 'Hemat');
    assert.ok(parsed.flowToken?.startsWith('wf:11111111-'));
  });

  it('7. extractNfmReplyFromWebhook mem-parsing format Evolution/Baileys dan aman saat JSON rusak', () => {
    const validEvolution = {
      message: {
        interactiveResponseMessage: {
          nativeFlowResponseMessage: {
            paramsJson: JSON.stringify({ nama: 'Siti', jumlah: 3 }),
          },
        },
      },
    };
    const parsed = extractNfmReplyFromWebhook(validEvolution);
    assert.ok(parsed);
    assert.equal(parsed.sourceFormat, 'evolution_baileys');
    assert.equal(parsed.responseJson.nama, 'Siti');

    const malformed = {
      message: {
        interactiveResponseMessage: {
          nativeFlowResponseMessage: {
            paramsJson: '{not-valid-json',
          },
        },
      },
    };
    assert.equal(extractNfmReplyFromWebhook(malformed), undefined);
  });

  it('8. buildFlowToken & parseFlowToken melakukan round-trip UUID akurat dan menolak format salah', () => {
    const flowId = '11111111-1111-4111-8111-111111111111';
    const convId = '22222222-2222-4222-8222-222222222222';
    const token = buildFlowToken(flowId, convId, 'n9x');
    const parsed = parseFlowToken(token);
    assert.deepEqual(parsed, { flowId, conversationId: convId });
    assert.equal(parseFlowToken('invalid-token'), null);
    assert.equal(parseFlowToken('wf:not-a-uuid:also-bad:1'), null);
  });
});
