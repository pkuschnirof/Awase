/**
 * Canonical encoding. Two replicas hold the same state when these bytes match,
 * so every convergence check in this codebase compares canonical form rather
 * than walking objects.
 */

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** Object keys sorted; no insertion order, no whitespace, integers only for numbers. */
export function encode(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(encode).join(',')}]`;
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError(`non-finite number: ${value}`);
      if (!Number.isInteger(value)) throw new TypeError(`non-integer number: ${value}`);
      return String(value);
    case 'string':
      return JSON.stringify(value);
    case 'undefined':
      throw new TypeError('undefined has no canonical form');
    case 'object': {
      const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${encode(value[k])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`no canonical form for ${typeof value}`);
  }
}

/** 64-bit FNV-1a over the canonical form, as 16 lowercase hex digits. */
export function fingerprint(value) {
  const text = typeof value === 'string' ? value : encode(value);
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    hash = ((hash ^ BigInt(code & 0xff)) * FNV_PRIME) & MASK64;
    if (code > 0xff) hash = ((hash ^ BigInt(code >> 8)) * FNV_PRIME) & MASK64;
  }
  return hash.toString(16).padStart(16, '0');
}

export function byteLength(value) {
  return Buffer.byteLength(typeof value === 'string' ? value : encode(value), 'utf8');
}
