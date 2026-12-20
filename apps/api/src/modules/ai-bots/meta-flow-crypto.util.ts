import * as crypto from 'node:crypto';

export class MetaFlowDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MetaFlowDecryptionError';
  }
}

export interface EncryptedMetaFlowPayload {
  encrypted_flow_data: string;
  encrypted_aes_key: string;
  initial_vector: string;
}

const AES_GCM_TAG_LENGTH = 16;

/**
 * Verifies Meta's X-Hub-Signature-256 HMAC-SHA256 header against raw request bytes
 * using timing-safe equality before any decryption occurs.
 */
export function verifyMetaHubSignature256(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.startsWith('sha256=')) return false;
  const providedHex = trimmed.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Generates an RSA-2048 key pair in SPKI / PKCS8 PEM format for Meta WhatsApp Flows encryption.
 */
export function generateMetaFlowRsaKeyPair(): {
  publicKeyPem: string;
  privateKeyPem: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
  };
}

/**
 * Decrypts incoming Meta WhatsApp Flows Data Exchange request using RSA-OAEP (SHA-256)
 * for the AES key and AES-128-GCM for the JSON payload.
 * Throws MetaFlowDecryptionError on key mismatch or tampering (mapped to HTTP 421 per Meta spec).
 */
export function decryptMetaFlowRequest(
  body: EncryptedMetaFlowPayload,
  privateKeyPem: string,
  passphrase?: string | null,
): {
  decryptedBody: Record<string, unknown>;
  aesKeyBuffer: Buffer;
  initialVectorBuffer: Buffer;
} {
  if (
    !body?.encrypted_aes_key ||
    !body?.encrypted_flow_data ||
    !body?.initial_vector
  ) {
    throw new MetaFlowDecryptionError('Payload enkripsi Meta Flows tidak lengkap.');
  }

  let aesKeyBuffer: Buffer;
  try {
    const encryptedAesKeyBuf = Buffer.from(body.encrypted_aes_key, 'base64');
    aesKeyBuffer = crypto.privateDecrypt(
      {
        key: privateKeyPem,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
        ...(passphrase ? { passphrase } : {}),
      },
      encryptedAesKeyBuf,
    );
  } catch (err) {
    throw new MetaFlowDecryptionError(
      `Gagal mendekripsi AES key dengan RSA private key: ${err instanceof Error ? err.message : 'key mismatch'}`,
    );
  }

  const initialVectorBuffer = Buffer.from(body.initial_vector, 'base64');
  const flowDataBuf = Buffer.from(body.encrypted_flow_data, 'base64');
  if (flowDataBuf.length <= AES_GCM_TAG_LENGTH) {
    throw new MetaFlowDecryptionError('Data flow terenkripsi tidak valid.');
  }

  try {
    const ciphertext = flowDataBuf.subarray(0, flowDataBuf.length - AES_GCM_TAG_LENGTH);
    const authTag = flowDataBuf.subarray(flowDataBuf.length - AES_GCM_TAG_LENGTH);

    const decipher = crypto.createDecipheriv('aes-128-gcm', aesKeyBuffer, initialVectorBuffer);
    decipher.setAuthTag(authTag);
    const decryptedRaw = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      'utf8',
    );
    const decryptedBody = JSON.parse(decryptedRaw) as Record<string, unknown>;

    return {
      decryptedBody,
      aesKeyBuffer,
      initialVectorBuffer,
    };
  } catch (err) {
    throw new MetaFlowDecryptionError(
      `Gagal mendekripsi payload AES-128-GCM: ${err instanceof Error ? err.message : 'invalid ciphertext'}`,
    );
  }
}

/**
 * Encrypts outgoing Meta WhatsApp Flows Data Exchange response using AES-128-GCM
 * with the bit-flipped initial vector required by Meta's official spec.
 */
export function encryptMetaFlowResponse(
  responseObj: Record<string, unknown>,
  aesKeyBuffer: Buffer,
  initialVectorBuffer: Buffer,
): string {
  const flippedIv = Buffer.allocUnsafe(initialVectorBuffer.length);
  for (let i = 0; i < initialVectorBuffer.length; i++) {
    flippedIv[i] = (~initialVectorBuffer[i]) & 0xff;
  }

  const cipher = crypto.createCipheriv('aes-128-gcm', aesKeyBuffer, flippedIv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(responseObj), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return encrypted.toString('base64');
}

/**
 * Helper used for local encrypted ping health checks and unit tests.
 */
export function encryptMetaFlowRequestForTest(
  payload: Record<string, unknown>,
  publicKeyPem: string,
): {
  body: EncryptedMetaFlowPayload;
  aesKeyBuffer: Buffer;
  initialVectorBuffer: Buffer;
} {
  const aesKeyBuffer = crypto.randomBytes(16);
  const initialVectorBuffer = crypto.randomBytes(16);

  const encryptedAesKey = crypto.publicEncrypt(
    {
      key: publicKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    aesKeyBuffer,
  );

  const cipher = crypto.createCipheriv('aes-128-gcm', aesKeyBuffer, initialVectorBuffer);
  const encryptedFlowData = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  return {
    body: {
      encrypted_aes_key: encryptedAesKey.toString('base64'),
      encrypted_flow_data: encryptedFlowData.toString('base64'),
      initial_vector: initialVectorBuffer.toString('base64'),
    },
    aesKeyBuffer,
    initialVectorBuffer,
  };
}

/**
 * Decrypts a response encrypted with encryptMetaFlowResponse (used in health ping self-check & tests).
 */
export function decryptMetaFlowResponseForTest(
  base64Response: string,
  aesKeyBuffer: Buffer,
  initialVectorBuffer: Buffer,
): Record<string, unknown> {
  const flippedIv = Buffer.allocUnsafe(initialVectorBuffer.length);
  for (let i = 0; i < initialVectorBuffer.length; i++) {
    flippedIv[i] = (~initialVectorBuffer[i]) & 0xff;
  }

  const raw = Buffer.from(base64Response, 'base64');
  const ciphertext = raw.subarray(0, raw.length - AES_GCM_TAG_LENGTH);
  const authTag = raw.subarray(raw.length - AES_GCM_TAG_LENGTH);
  const decipher = crypto.createDecipheriv('aes-128-gcm', aesKeyBuffer, flippedIv);
  decipher.setAuthTag(authTag);
  const text = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(text) as Record<string, unknown>;
}
