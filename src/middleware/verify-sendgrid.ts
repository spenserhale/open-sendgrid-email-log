function normalizeBase64(value: string): string {
  return value.replace(/-/g, '+').replace(/_/g, '/');
}

function base64ToArrayBuffer(value: string): ArrayBuffer {
  const normalized = normalizeBase64(value.trim());
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function pemToSpki(pemOrBase64: string): ArrayBuffer {
  const cleaned = pemOrBase64
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');

  return base64ToArrayBuffer(cleaned);
}

export async function verifyEcdsaSignature(
  publicKeyPem: string,
  body: string,
  signatureHeader: string,
  timestampHeader: string,
): Promise<boolean> {
  if (!signatureHeader || !timestampHeader || !publicKeyPem) {
    return false;
  }

  const signature = base64ToArrayBuffer(signatureHeader);
  const keyData = pemToSpki(publicKeyPem);

  const key = await crypto.subtle.importKey(
    'spki',
    keyData,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );

  const payload = new TextEncoder().encode(`${timestampHeader}${body}`);

  return crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    signature,
    payload,
  );
}
