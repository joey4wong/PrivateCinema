// Shared browser/Node encryption format. No key or password is stored in source control.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const ITERATIONS = 250000;
const toB64 = bytes => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
const fromB64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export async function deriveKey(password, salt, iterations = ITERATIONS) {
  if (!password || typeof password !== 'string') throw new Error('Password required');
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) throw new Error('Invalid KDF work factor');
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'}, material, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
}
export async function encryptCatalog(items, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, encoder.encode(JSON.stringify(items))));
  return {envelope:{version:1,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,salt:toB64(salt),iv:toB64(iv),data:toB64(data)},key};
}
export async function decryptCatalog(envelope, password) {
  if (envelope?.version !== 1 || envelope.kdf !== 'PBKDF2-SHA256') throw new Error('Unsupported catalog format');
  const salt = fromB64(envelope.salt), iv = fromB64(envelope.iv);
  if (salt.length !== 16 || iv.length !== 12) throw new Error('Invalid catalog');
  const key = await deriveKey(password, salt, envelope.iterations);
  return decryptWithKey(envelope, key);
}
/** Decrypt with a previously derived (non-extractable) key, e.g. one remembered on this device. */
export async function decryptWithKey(envelope, key) {
  if (envelope?.version !== 1 || envelope.kdf !== 'PBKDF2-SHA256') throw new Error('Unsupported catalog format');
  const iv = fromB64(envelope.iv);
  if (iv.length !== 12) throw new Error('Invalid catalog');
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv}, key, fromB64(envelope.data));
  const items = JSON.parse(decoder.decode(plain));
  if (!Array.isArray(items)) throw new Error('Invalid catalog');
  return {items,key};
}
export async function encryptImage(bytes, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, bytes));
  const output = new Uint8Array(iv.length + data.length); output.set(iv); output.set(data, iv.length);
  return output;
}
export async function decryptImage(bytes, key) {
  if (bytes.byteLength < 29) throw new Error('Invalid image');
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));
}

export async function resealCatalog(items, key, priorEnvelope) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, encoder.encode(JSON.stringify(items))));
  return {...priorEnvelope,iv:toB64(iv),data:toB64(data)};
}
