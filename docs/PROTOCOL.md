# Protocol `awase/1`

Two messages, both over the same shapes whatever the transport. `apps/api/src/sync/protocol.js` is
the only place these are built or read; the in-process transport and the HTTP one both go through
it, so a scenario written against one runs unchanged over the other.

## The stamp on the wire

A stamp travels as fixed-width text, so string order matches stamp order and a sorted list of
encoded stamps is a sorted list of stamps:

```
000001764000000123.000007.replica-04
   wall (15 digits)  counter  replica
```

## An operation on the wire

```json
{ "id": "replica-04/12", "doc": "card:k7", "kind": "set",
  "stamp": "000001764000000123.000007.replica-04",
  "path": "labels/urgent", "value": true }

{ "id": "replica-04/13", "doc": "card:k7", "kind": "presence",
  "stamp": "000001764000000124.000000.replica-04",
  "state": "gone" }
```

`id` is `<replica>/<counter>`. It is derived, never random, and it is what makes delivery
idempotent: an operation already held is reported as a duplicate rather than appended again. The
replica in the id and the replica in the stamp must agree, and an operation where they disagree is
refused.

`path` addresses a register directly (`title`) or a map key (`labels/urgent`). A `presence`
operation carries no path: the field it writes is the one the document type declares.

## Push

```
POST /api/ops
{ "protocol": "awase/1", "ops": [ ... ] }

200
{ "protocol": "awase/1", "cursor": 341,
  "accepted": ["replica-04/12"], "duplicates": ["replica-04/11"] }
```

The client retires from its outbox everything in `accepted` **and** everything in `duplicates`: a
duplicate means the service already holds it, which is the same outcome from the client's side.

A batch is all-or-nothing on validation. If one operation in it is refused the response is a 422
and the stream is where it was, so a client never has to work out how far a partially accepted
batch got.

## Pull

```
GET /api/ops?from=330&limit=500

200
{ "protocol": "awase/1", "cursor": 341, "remaining": 0, "ops": [ ... ] }
```

`cursor` is where this reader has now reached; `remaining` is how much is left after this page. A
session loops until `remaining` is zero. `from` equal to the end of the stream is an empty page;
`from` past the end is a 409 `cursor_expired`.

## A session

```
send the outbox  ->  retire what came back accepted or duplicate
read forward     ->  integrate, advance the cursor, repeat while remaining > 0
```

That is the whole of `apps/api/src/client/session.js`. Running it twice with nothing to send and
nothing to read changes nothing, so a session is safe to run on a timer, on reconnection, or on
both.

Integration advances the receiving replica's clock past every stamp it applies, which is what keeps
a replica that has been away from issuing stamps in the past of what it just received.

## What the transport has to provide

```js
{
  push(ops)            // -> { cursor, accepted: [id], duplicates: [id] }
  pull(cursor, limit)  // -> { cursor, remaining, ops: [op] }
}
```

Nothing else. `localTransport(store)` calls the store directly and still goes through the wire
shapes; `httpTransport(base)` is the same two methods over `fetch`. The in-process one can be
disconnected and reconnected, which is how the offline scenarios in the suite are written.
