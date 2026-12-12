/** Compiles a schema document into the lookup the merge path uses. */

import { SchemaError } from '../errors.js';
import { compileField } from './types.js';

const NAME_PATTERN = /^[a-z][a-z0-9_]{0,38}$/;

export function compileSchema(doc) {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new SchemaError('schema must be an object');
  }
  if (typeof doc.name !== 'string' || !NAME_PATTERN.test(doc.name)) {
    throw new SchemaError(`schema name must match ${NAME_PATTERN}`, { name: doc.name });
  }
  if (!Number.isSafeInteger(doc.revision) || doc.revision < 1) {
    throw new SchemaError('schema revision must be a positive integer', { revision: doc.revision });
  }
  if (doc.documents === null || typeof doc.documents !== 'object' || Array.isArray(doc.documents)) {
    throw new SchemaError('schema.documents must be an object');
  }

  const types = new Map();
  for (const [typeName, decl] of Object.entries(doc.documents)) {
    if (!NAME_PATTERN.test(typeName)) {
      throw new SchemaError(`document type must match ${NAME_PATTERN}`, { type: typeName });
    }
    if (decl === null || typeof decl !== 'object' || !decl.fields) {
      throw new SchemaError(`documents.${typeName} needs a fields object`, { type: typeName });
    }
    const fields = new Map();
    let presence = null;
    for (const [fieldName, fieldDecl] of Object.entries(decl.fields)) {
      if (!NAME_PATTERN.test(fieldName)) {
        throw new SchemaError(`field name must match ${NAME_PATTERN}`, {
          type: typeName,
          field: fieldName,
        });
      }
      const compiled = compileField(
        fieldName,
        fieldDecl,
        `documents.${typeName}.fields.${fieldName}`,
      );
      if (compiled.kind === 'presence') {
        if (presence) {
          throw new SchemaError(`documents.${typeName} declares two presence fields`, {
            type: typeName,
          });
        }
        presence = compiled;
      }
      fields.set(fieldName, compiled);
    }
    if (!presence) {
      throw new SchemaError(`documents.${typeName} declares no presence field`, { type: typeName });
    }
    types.set(
      typeName,
      Object.freeze({
        name: typeName,
        fields,
        presence,
        order: [...fields.keys()].sort(),
      }),
    );
  }

  if (types.size === 0) throw new SchemaError('schema declares no document types');

  return Object.freeze({
    name: doc.name,
    revision: doc.revision,
    types,

    type(name) {
      const found = types.get(name);
      if (!found) {
        throw new SchemaError(`unknown document type ${JSON.stringify(name)}`, {
          type: name,
          known: [...types.keys()],
        });
      }
      return found;
    },

    /** Splits an op path into its field and, for a map, its key. */
    resolve(typeName, path) {
      const type = this.type(typeName);
      if (typeof path !== 'string' || path.length === 0) {
        throw new SchemaError('op path must be a non-empty string', { type: typeName });
      }
      const slash = path.indexOf('/');
      const fieldName = slash < 0 ? path : path.slice(0, slash);
      const field = type.fields.get(fieldName);
      if (!field) {
        throw new SchemaError(`unknown field ${JSON.stringify(fieldName)} on ${typeName}`, {
          type: typeName,
          field: fieldName,
          known: type.order,
        });
      }
      const key = slash < 0 ? null : path.slice(slash + 1);
      if (field.kind === 'map') {
        if (key === null || key.length === 0) {
          throw new SchemaError(`map field ${fieldName} needs a key`, {
            type: typeName,
            field: fieldName,
          });
        }
        if (key.length > field.keyMax || key.includes('/')) {
          throw new SchemaError(`map key on ${fieldName} is not addressable`, {
            type: typeName,
            field: fieldName,
            keyMax: field.keyMax,
          });
        }
      } else if (key !== null) {
        throw new SchemaError(`${field.kind} field ${fieldName} takes no key`, {
          type: typeName,
          field: fieldName,
        });
      }
      return { field, key };
    },
  });
}
