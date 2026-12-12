/** The declared vocabulary. A schema naming anything else does not compile. */

import { SchemaError } from '../errors.js';

export const REGISTER_VALUE_TYPES = ['text', 'integer', 'enum', 'instant', 'boolean'];
export const FIELD_KINDS = ['register', 'map', 'presence'];

const TEXT_MAX_DEFAULT = 4096;

function assertPlainObject(value, where) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new SchemaError(`${where} must be an object`, { where });
  }
}

/** A validator closes over the declaration, so a value is checked without re-reading it. */
export function compileValueValidator(decl, where) {
  assertPlainObject(decl, where);
  const of = decl.of;
  if (!REGISTER_VALUE_TYPES.includes(of)) {
    throw new SchemaError(`${where}: unknown value type ${JSON.stringify(of)}`, {
      where,
      known: REGISTER_VALUE_TYPES,
    });
  }

  if (of === 'enum') {
    const values = decl.values;
    if (!Array.isArray(values) || values.length === 0) {
      throw new SchemaError(`${where}: enum needs a non-empty values array`, { where });
    }
    if (!values.every((v) => typeof v === 'string')) {
      throw new SchemaError(`${where}: enum values must be text`, { where });
    }
    if (new Set(values).size !== values.length) {
      throw new SchemaError(`${where}: enum values repeat`, { where });
    }
    const allowed = new Set(values);
    return {
      of,
      values: [...values],
      check(value) {
        if (value === null) return null;
        if (!allowed.has(value)) return `not one of ${values.join('|')}`;
        return null;
      },
    };
  }

  if (of === 'text') {
    const max = decl.max ?? TEXT_MAX_DEFAULT;
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new SchemaError(`${where}: text max must be a positive integer`, { where });
    }
    return {
      of,
      max,
      check(value) {
        if (value === null) return null;
        if (typeof value !== 'string') return 'not text';
        if (value.length > max) return `longer than ${max}`;
        return null;
      },
    };
  }

  if (of === 'integer' || of === 'instant') {
    const min = decl.min ?? (of === 'instant' ? 0 : Number.MIN_SAFE_INTEGER);
    const max = decl.max ?? Number.MAX_SAFE_INTEGER;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
      throw new SchemaError(`${where}: ${of} bounds must be safe integers with min <= max`, {
        where,
      });
    }
    return {
      of,
      min,
      max,
      check(value) {
        if (value === null) return null;
        if (!Number.isSafeInteger(value)) return 'not a safe integer';
        if (value < min || value > max) return `outside ${min}..${max}`;
        return null;
      },
    };
  }

  return {
    of,
    check(value) {
      if (value === null) return null;
      if (typeof value !== 'boolean') return 'not a boolean';
      return null;
    },
  };
}

export function compileField(name, decl, where) {
  assertPlainObject(decl, where);
  const kind = decl.type;
  if (!FIELD_KINDS.includes(kind)) {
    throw new SchemaError(`${where}: unknown field type ${JSON.stringify(kind)}`, {
      where,
      known: FIELD_KINDS,
    });
  }

  if (kind === 'presence') {
    return Object.freeze({ name, kind, path: name });
  }

  if (kind === 'register') {
    return Object.freeze({
      name,
      kind,
      path: name,
      value: compileValueValidator(decl, where),
    });
  }

  const inner = decl.of;
  assertPlainObject(inner, `${where}.of`);
  if (inner.type !== 'register') {
    throw new SchemaError(`${where}: a map holds registers, not ${JSON.stringify(inner.type)}`, {
      where,
    });
  }
  const keyMax = decl.keyMax ?? 64;
  if (!Number.isSafeInteger(keyMax) || keyMax < 1) {
    throw new SchemaError(`${where}: keyMax must be a positive integer`, { where });
  }
  return Object.freeze({
    name,
    kind,
    path: name,
    keyMax,
    value: compileValueValidator(inner, `${where}.of`),
  });
}
