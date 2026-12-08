// Client-side End-to-End Encryption (ECDH P-256 + AES-GCM 256)
// Server stores only public keys and encrypted ciphertext; plaintext never leaves the client for E2EE rooms.

const KEY_STORAGE_DB = 'nexo_e2ee_keystore';
const KEY_STORE_NAME = 'keypairs';

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_STORAGE_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(KEY_STORE_NAME)) {
        req.result.createObjectStore(KEY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function bufToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBuf(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function getOrCreateIdentityKeyPair(userId: string): Promise<{
  publicKeyJwk: string;
  privateKey: CryptoKey;
}> {
  const db = await openKeyDb();
  const existing = await new Promise<{ publicKeyJwk: string; privateKey: CryptoKey } | undefined>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE_NAME, 'readonly');
    const getReq = tx.objectStore(KEY_STORE_NAME).get(userId);
    getReq.onsuccess = () => resolve(getReq.result);
    getReq.onerror = () => reject(getReq.error);
  });
  if (existing) return existing;

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const exportedPub = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const record = {
    publicKeyJwk: JSON.stringify(exportedPub),
    privateKey: keyPair.privateKey,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
    const putReq = tx.objectStore(KEY_STORE_NAME).put(record, userId);
    putReq.onsuccess = () => resolve();
    putReq.onerror = () => reject(putReq.error);
  });
  return record;
}

export async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: string
): Promise<CryptoKey> {
  const jwk = JSON.parse(peerPublicKeyJwk) as JsonWebKey;
  const peerPub = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPub },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveDeterministicScopeKey(scopeId: string, secretMaterial: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${scopeId}:${secretMaterial}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`nexo-e2ee-${scopeId}`),
      iterations: 50_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptE2eeText(
  plaintext: string,
  aesKey: CryptoKey
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
  return {
    ciphertext: bufToBase64(cipherBuf),
    iv: bufToBase64(iv),
  };
}

export async function decryptE2eeText(
  ciphertext: string,
  ivB64: string,
  aesKey: CryptoKey
): Promise<string> {
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(base64ToBuf(ivB64)) },
    aesKey,
    base64ToBuf(ciphertext)
  );
  return new TextDecoder().decode(plainBuf);
}
