# Schemas and profiles

Two JSON files decide what an instance is. Nothing under `apps/api/src` reads either of them for
anything domain-specific: the schema compiles to a lookup the merge path queries, and the profile
names which schema, which workspace and which workload.

## A schema

```json
{
  "name": "board",
  "revision": 3,
  "documents": {
    "card": { "fields": { "...": {} } },
    "column": { "fields": { "...": {} } }
  }
}
```

`name` and `revision` identify the shape an instance is running. A document type is a set of named
fields, and every type declares exactly one `presence` field.

## Field kinds

### `presence`

```json
{ "type": "presence" }
```

The document's existence. Merges delete-wins: once `gone`, gone. Exactly one per document type, and
it is written with a `presence` operation rather than by setting the field.

### `register`

```json
{ "type": "register", "of": "text", "max": 280 }
{ "type": "register", "of": "integer", "min": 0, "max": 100 }
{ "type": "register", "of": "enum", "values": ["intake", "active"] }
{ "type": "register", "of": "instant" }
{ "type": "register", "of": "boolean" }
```

One value, merging on the greater stamp. `null` is always accepted and means cleared.

| `of` | Holds | Declaration |
| --- | --- | --- |
| `text` | A string | `max` length, default 4096 |
| `integer` | A safe integer | `min`, `max` |
| `instant` | Epoch milliseconds as an integer | `min` defaults to 0 |
| `enum` | One of a declared list | `values`, non-empty, no repeats |
| `boolean` | `true` or `false` | — |

### `map`

```json
{ "type": "map", "keyMax": 32, "of": { "type": "register", "of": "boolean" } }
```

Registers under keys chosen at runtime, each merging independently. A map holds registers; a map of
maps does not compile. Keys may not contain `/`, because `/` is what separates the field from the
key in an operation path.

A key that has been written stays present. Clearing it is writing `null` — see the decision record
for why there is no removal operation.

## Validation

The compiler refuses, at load, with the list of what is known:

- a field kind or value type outside the vocabulary
- a document type with no presence field, or with two
- an enum with no values, repeated values, or non-text values
- a map whose `of` is not a register
- a name outside `^[a-z][a-z0-9_]{0,38}$`

At runtime, `resolve(type, path)` refuses an unknown field, a map path with no key, a key over
`keyMax`, a key containing `/`, and a key on a field that is not a map.

## A profile

```json
{
  "name": "board",
  "workspace": "board",
  "schema": "board",
  "documentType": "card",
  "port": 4200,
  "sync": { "pageLimit": 500 },
  "workload": {
    "seed": 20261212,
    "replicas": 5,
    "documents": 40,
    "editsPerReplica": 60,
    "offlineWindows": 2
  }
}
```

Every command takes `--profile=<name>`. The two shipped profiles, `board` and `catalog`, run the
same engine over different schemas, different volumes and different page sizes.

## Adding a domain

1. Write `schemas/<name>.json`.
2. Write `profiles/<name>.json` pointing at it.
3. Run `npm run converge -- --profile=<name>`.

No code changes. The workload generator reads the field declarations and produces values that fit
them, so a new schema gets a workload without being taught how.
