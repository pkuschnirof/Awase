/** Error classes carrying a stable `code` for the HTTP edge to map. */

export class AwaseError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.name = 'AwaseError';
    this.code = code;
    this.detail = detail;
  }
}

export class SchemaError extends AwaseError {
  constructor(message, detail) {
    super('schema_invalid', message, detail);
    this.name = 'SchemaError';
  }
}

export class OpError extends AwaseError {
  constructor(message, detail) {
    super('op_invalid', message, detail);
    this.name = 'OpError';
  }
}

export class SyncError extends AwaseError {
  constructor(code, message, detail) {
    super(code, message, detail);
    this.name = 'SyncError';
  }
}

export const HTTP_STATUS_BY_CODE = {
  schema_invalid: 422,
  op_invalid: 422,
  unknown_document: 404,
  unknown_schema: 404,
  cursor_expired: 409,
  replica_unknown: 404,
};
