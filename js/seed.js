/**
 * Minecraft Java seed parsing and formatting.
 *
 * Java Edition treats a seed as a signed 64-bit long. Numeric input that fits
 * in a long is parsed directly; anything else (including out-of-range numbers)
 * becomes String.hashCode(), exactly like WorldOptions.parseSeed in vanilla.
 */

export const MIN_SEED = -(1n << 63n);
export const MAX_SEED = (1n << 63n) - 1n;

export class SeedInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "SeedInputError";
  }
}

/** Java String.hashCode() over UTF-16 code units, returned as a signed int32. */
export function javaStringHash(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  }
  return hash;
}

/**
 * Parse user input using vanilla Minecraft rules.
 * @param {string} input
 * @returns {bigint} signed 64-bit seed
 */
export function parseSeedInput(input) {
  const text = String(input ?? "").trim();
  if (!text) throw new SeedInputError("请输入世界种子");

  if (/^[+-]?\d+$/.test(text)) {
    let value = null;
    try {
      value = BigInt(text);
    } catch {
      value = null;
    }
    if (value !== null && value >= MIN_SEED && value <= MAX_SEED) return value;
    // Out-of-range numbers fall through: vanilla hashes them as text.
  }

  return BigInt(javaStringHash(text));
}

/** Normalise any value to a signed 64-bit BigInt. */
export function toSigned64(value) {
  return BigInt.asIntN(64, BigInt(value));
}

/** The decimal form Minecraft shows in the seed field. */
export function formatSeed(seed) {
  return toSigned64(seed).toString();
}

/** Split a 64-bit seed into two unsigned 32-bit halves for the WASM ABI. */
export function splitSeed(seed) {
  const u = BigInt.asUintN(64, BigInt(seed));
  return [Number(u & 0xffffffffn), Number((u >> 32n) & 0xffffffffn)];
}

/** Cryptographically random signed 64-bit seed. */
export function randomSeed() {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return toSigned64(value);
}

/** Small hint shown below the seed field. */
export function describeSeedInput(input) {
  const text = String(input ?? "").trim();
  if (!text) return { kind: "empty", text: "输入数字或文本种子；文本会按 Java 规则转换。" };
  if (/^[+-]?\d+$/.test(text)) {
    try {
      const value = BigInt(text);
      if (value >= MIN_SEED && value <= MAX_SEED) {
        return { kind: "number", text: "数字种子，将按 Java long 解析。" };
      }
    } catch {
      // fall through
    }
    return { kind: "hashed", text: "超出 64 位范围，将按文本种子哈希。" };
  }
  const hashed = formatSeed(parseSeedInput(text));
  return { kind: "text", text: `文本种子 → Java 哈希结果 ${hashed}` };
}

/** Signed, grouped integer for coordinates. */
export function formatInt(value) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? new Intl.NumberFormat("zh-CN").format(n) : "—";
}

/** Approximate structure distance in blocks. */
export function formatDistance(blocks) {
  const n = Math.max(0, Math.round(Number(blocks) || 0));
  return `${new Intl.NumberFormat("zh-CN").format(n)} 格`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
