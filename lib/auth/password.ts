import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PBKDF2_ITERATIONS,
} from "../policies";

const ALGO_PREFIX = "pbkdf2_sha256";
const SALT_BYTES = 16;
const KEY_BITS = 256;
const MIN_ALLOWED_ITERATIONS = 10_000;
const MAX_ALLOWED_ITERATIONS = 100_000;
const DUMMY_STORED_HASH = `${ALGO_PREFIX}$${PBKDF2_ITERATIONS}$${"00".repeat(SALT_BYTES)}$${"00".repeat(KEY_BITS / 8)}`;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Bytes(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return bytesToHex(new Uint8Array(digest));
}

export function validatePasswordInput(password: unknown): string | null {
  if (typeof password !== "string") {
    return "Vui lòng nhập mật khẩu hợp lệ.";
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Mật khẩu không vượt quá ${PASSWORD_MAX_LENGTH} ký tự.`;
  }
  if (!password.trim()) {
    return "Mật khẩu không được chỉ chứa khoảng trắng.";
  }
  return null;
}

export async function hashPassword(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const err = validatePasswordInput(password);
  if (err) throw new Error(err);
  const clamped = Math.min(
    MAX_ALLOWED_ITERATIONS,
    Math.max(MIN_ALLOWED_ITERATIONS, Math.trunc(iterations)),
  );
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Bytes(password, salt, clamped);
  return `${ALGO_PREFIX}$${clamped}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (
    typeof password !== "string" ||
    !password ||
    password.length > PASSWORD_MAX_LENGTH ||
    typeof storedHash !== "string"
  ) {
    return false;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== ALGO_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_ALLOWED_ITERATIONS ||
    iterations > MAX_ALLOWED_ITERATIONS
  ) {
    return false;
  }
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!salt || salt.length !== SALT_BYTES || !expected || expected.length !== KEY_BITS / 8) {
    return false;
  }
  const actual = await derivePbkdf2Bytes(password, salt, iterations);
  return timingSafeEqualBytes(actual, expected);
}

/** Runs dummy PBKDF2 derivation when an email does not exist to prevent timing enumeration. */
export async function verifyPasswordWhenUserMissing(password: string): Promise<void> {
  const candidate =
    typeof password === "string" && password.length <= PASSWORD_MAX_LENGTH
      ? password || "dummy-password"
      : "dummy-password";
  await verifyPassword(candidate, DUMMY_STORED_HASH);
}
