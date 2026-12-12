# Awase

An offline-first synchronisation service. Replicas hold their own copy of a document, accept edits
with no connection and no coordination, and converge when they exchange operations. What a document
contains is not code — it is declarative data: a schema of typed fields, one instance per
workspace, the domain in a profile.

Nothing under `apps/api/src` reads the domain. Adding one is a schema and a profile, both JSON.

```
npm install
npm test              # the service: 48 tests
npm run test:web      # the console view model: 10 tests
npm run converge      # fold every document of the workload in 200 delivery orders
npm run workload      # run the workload, then read it back at four different page sizes
npm run metadata      # what the workspace costs to hold, as the workload accumulates
npm run serve         # the HTTP surface on :4200
npm run dev:web       # the console on :5290
```

## The fact everything else follows from

**Two replicas that hold the same set of operations hold the same state — whatever order the
operations arrived in.**

That is not a property of the transport. It is a property of the merge: every field is a value
paired with a stamp, and merging two of them picks the greater stamp. Picking a maximum is
commutative, associative and idempotent, so folding a set of operations does not depend on the
order of the fold, delivering an operation twice is delivering it once, and a replica that receives
a subset is simply earlier, never wrong.

Three consequences shape the whole codebase:

1. **The stamp has to be a total order, and it cannot be the wall clock.** Two replicas disagree
   about the time, and one of them can step backwards. The stamp is a hybrid logical clock —
   `wall`, `counter`, `replica` — where the counter carries the order the wall cannot and the
   replica id breaks the last tie. Without the third field two replicas writing in the same
   millisecond would be unordered, and the merge would have to choose by arrival.

2. **Comparing replicas needs a canonical form.** "The same state" is a claim about bytes, so
   state is encoded with keys sorted and numbers constrained to integers, and two replicas are
   compared by that encoding rather than by walking objects. Every convergence check in the
   repository is a byte comparison.

3. **Withdrawal cannot be a value.** If presence were a register, a stale `live` arriving after a
   `gone` would resurrect the document. Presence is delete-wins: once gone, gone, whatever stamp
   arrives later. It is the one merge in the system that ignores the stamp order on purpose.

## What is in here

| Piece | Where |
| --- | --- |
| Hybrid logical clock, total stamp order, fixed-width encoding | `apps/api/src/hlc.js` |
| Canonical encoding and content fingerprint | `apps/api/src/canonical.js` |
| Schema vocabulary, compiler and path resolution | `apps/api/src/schema/` |
| Operations: construction, validation against the schema, wire form | `apps/api/src/ops/` |
| Merge of registers, maps and presence; fold into document state | `apps/api/src/merge/` |
| Conformance harness: fold one set in many orders, report what disagreed | `apps/api/src/merge/convergence.js` |
| Per-document operation set with its own footprint | `apps/api/src/log/` |
| Authoritative store, stream sequence, delta pages by cursor | `apps/api/src/store/` |
| Wire protocol, version vectors | `apps/api/src/sync/` |
| Client replica, outbox, session loop, two transports | `apps/api/src/client/` |
| Seeded workload generator with offline stretches and withdrawals | `apps/api/src/workload/` |
| Footprint report and its curve against operations applied | `apps/api/src/metrics/` |
| HTTP surface | `apps/api/src/http/` |
| Console: documents, provenance, replicas, convergence, footprint | `apps/web/` |

## The declared shape

A schema names document types and their fields. The vocabulary is three field kinds and five value
types, and a schema naming anything else does not compile — it fails at load with the list of what
is known, rather than loading and leaving a hole to be found later.

```json
{
  "name": "board",
  "revision": 3,
  "documents": {
    "card": {
      "fields": {
        "exists":  { "type": "presence" },
        "title":   { "type": "register", "of": "text", "max": 280 },
        "column":  { "type": "register", "of": "enum", "values": ["intake", "active", "blocked", "closed"] },
        "weight":  { "type": "register", "of": "integer", "min": 0, "max": 100 },
        "labels":  { "type": "map", "keyMax": 32, "of": { "type": "register", "of": "boolean" } }
      }
    }
  }
}
```

- **`register`** holds one value of a declared type. Writing `null` clears it.
- **`map`** holds registers under keys chosen at runtime, each merging on its own.
- **`presence`** is the document's existence, and every document type declares exactly one.

Two shipped schemas, `board` and `catalog`, exercise the same engine over different domains.

## Replication

The service holds one authoritative stream per workspace. An accepted operation takes the next
sequence number; a client reads forward from the cursor it reached. A client therefore cannot hold
operation *n* without holding everything before it, which is what makes causal delivery a property
of the stream rather than something each client has to reconstruct.

A client replica applies its own edits to local state immediately and queues them in an outbox.
Nothing in `apps/api/src/client` waits for the service: the same code runs with the connection up
or down, and an exchange is *send the outbox, then read forward*. Running it twice with nothing to
send changes nothing.

```js
const replica = new Replica(schema, 'replica-01');
const card = replica.create('card', 'k7');
replica.set(card, 'title', 'written with no connection');
replica.set(card, 'labels/urgent', true);

await drain(replica, httpTransport('http://localhost:4200'));
```

## How convergence is checked

By folding, not by sampling. `foldInEveryOrder` takes one document's operations and folds them in
the stamp order, in its reverse, and in as many seeded shuffles as asked for, then reports every
order whose canonical form differed from the rest — with the delivery sequence that produced it, so
a disagreement is reproduced rather than described.

The suite runs it over 1,258 orders on one hand-built document and over every document of a
generated workload. `npm run converge` does the same from the command line, and
`GET /api/documents/:id/convergence?orders=&seed=` does it over HTTP.

The workload itself is a committed generator rather than a captured dump: the same seed produces
the same operations, so a figure is reproduced without shipping data. It includes the awkward cases
from the start — replicas that work a stretch offline, writes that land on the same field within
the same millisecond, documents withdrawn while someone else is still editing them.

## What the workspace costs to hold

`npm run metadata` reports the bytes held, split between the state a reader needs and the operation
set behind it, at each slice of the workload:

```
ops  docs  state bytes  op bytes  total  bytes/doc
---  ----  -----------  --------  -----  ---------
 56    40         5893      6652  12545        314
168    40        12668     21274  33942        849
340    40        20083     43772  63855       1596
```

The figure to watch is **bytes per document against operations applied**, not wall-clock time: it
is independent of the hardware, and a counter does not hide what a timing does.

## The HTTP surface

| | |
| --- | --- |
| `GET /api/health` | protocol, workspace, stream cursor |
| `GET /api/schema` | the declared vocabulary of this instance |
| `GET /api/documents` | every document with its value and operation count |
| `GET /api/documents/:id` | value, canonical form and footprint |
| `GET /api/documents/:id/ops` | the operation set of one document |
| `GET /api/documents/:id/convergence` | fold it in many orders and report the disagreements |
| `POST /api/ops` | push operations; duplicates are reported, not re-appended |
| `GET /api/ops?from=&limit=` | read the stream forward from a cursor |
| `GET /api/replicas` | the version vector of the workspace |
| `GET /api/metrics` | service counters and the footprint report |

## Conventions

- **JavaScript ESM, no runtime dependencies in the service.** No build step; `node --test` is the
  runner. The console is the only part with dependencies, and they are React and Vite.
- **An operation is immutable and addressed by id.** `<replica>/<counter>`, so receiving it twice
  is receiving it once, and no identifier is random: a run replays.
- **Errors carry a code**, and the HTTP edge maps codes to statuses in one table. A value the
  schema refuses is a 422 that never reaches the stream; a cursor past the end of the stream is a
  409 rather than an empty page.
- **Nothing is ignored silently.** An operation the schema does not allow raises rather than being
  dropped: a silently discarded operation is a lost edit, and a lost edit does not raise anything
  anywhere else either.

## Licence

Apache-2.0. See `LICENSE` and `NOTICE`.

Copyright 2026 Pablo Kuschniroff.
