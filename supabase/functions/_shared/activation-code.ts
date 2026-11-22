const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const textEncoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export function generateActivationCode(): string {
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  const value = [...random].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  return `SARH-${value.match(/.{1,4}/g)?.join("-") ?? value}`;
}

export async function hashActivationCode(code: string): Promise<string> {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(normalized));
  return bytesToHex(new Uint8Array(digest));
}

async function encryptionKey(): Promise<CryptoKey> {
  const encoded = Deno.env.get("STORE_CODE_ENCRYPTION_KEY");
  if (!encoded) throw new Error("Missing server configuration: STORE_CODE_ENCRYPTION_KEY");
  const bytes = fromBase64(encoded);
  if (bytes.length !== 32) throw new Error("STORE_CODE_ENCRYPTION_KEY must decode to 32 bytes.");
  return crypto.subtle.importKey("raw", copyBuffer(bytes), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function assertActivationEncryptionConfigured(): Promise<void> {
  await encryptionKey();
}

export async function encryptActivationCode(code: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(),
    copyBuffer(textEncoder.encode(code)),
  );
  return { ciphertext: toBase64(new Uint8Array(encrypted)), iv: toBase64(iv) };
}

export async function decryptActivationCode(ciphertext: string, iv: string): Promise<string> {
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: copyBuffer(fromBase64(iv)) },
    await encryptionKey(),
    copyBuffer(fromBase64(ciphertext)),
  );
  return new TextDecoder().decode(decrypted);
}
