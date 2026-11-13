import browser from "webextension-polyfill";
import {
  API_CRYPTO_KEY_ID,
  API_KEY_STORAGE_KEY,
  CRYPTO_KEY_STORE,
} from "../../shared/constants";
import { idbDelete, idbGet, idbPut } from "./db";

interface StoredApiKey {
  version: 1;
  iv: string;
  ciphertext: string;
  createdAt: number;
}

export class ApiKeyLockedError extends Error {
  constructor(message = "The stored API key cannot be decrypted. Re-enter it in Settings.") {
    super(message);
    this.name = "ApiKeyLockedError";
  }
}

let cachedPlaintext: string | null = null;

export async function saveApiKey(apiKey: string): Promise<void> {
  const value = apiKey.trim();
  if (!value) throw new Error("Enter a TypeSafe API key.");

  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  );

  await idbPut(CRYPTO_KEY_STORE, API_CRYPTO_KEY_ID, key);
  const record: StoredApiKey = {
    version: 1,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
    createdAt: Date.now(),
  };
  await browser.storage.local.set({ [API_KEY_STORAGE_KEY]: record });
  cachedPlaintext = value;
}

export async function getApiKey(): Promise<string | null> {
  if (cachedPlaintext) return cachedPlaintext;

  const record = await getStoredRecord();
  if (!record) return null;

  const key = await idbGet<CryptoKey>(CRYPTO_KEY_STORE, API_CRYPTO_KEY_ID);
  if (!key) throw new ApiKeyLockedError();

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(record.iv) },
      key,
      fromBase64(record.ciphertext),
    );
    cachedPlaintext = new TextDecoder().decode(plaintext);
    return cachedPlaintext;
  } catch (error) {
    throw new ApiKeyLockedError(
      `The stored API key could not be decrypted (${error instanceof Error ? error.message : "crypto error"}). Re-enter it in Settings.`,
    );
  }
}

export async function hasStoredApiKey(): Promise<boolean> {
  return (await getStoredRecord()) !== null;
}

export async function clearApiKey(): Promise<void> {
  cachedPlaintext = null;
  await browser.storage.local.remove(API_KEY_STORAGE_KEY);
  await idbDelete(CRYPTO_KEY_STORE, API_CRYPTO_KEY_ID);
}

export function forgetCachedApiKey(): void {
  cachedPlaintext = null;
}

async function getStoredRecord(): Promise<StoredApiKey | null> {
  const stored = await browser.storage.local.get(API_KEY_STORAGE_KEY);
  const record = stored[API_KEY_STORAGE_KEY] as StoredApiKey | undefined;
  if (!record || record.version !== 1 || !record.iv || !record.ciphertext) return null;
  return record;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
