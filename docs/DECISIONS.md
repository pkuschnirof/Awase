# Decisions

Decisions the code does not express by itself, with the reasoning that produced them. A decision
that turns out wrong gets a new entry superseding it rather than an edit, so what was believed at
the time stays legible.

---

## 2026-12-12 — The stamp is `wall`, `counter`, `replica`, and the replica is not optional

**Decided.** Every operation carries a hybrid logical clock stamp of three fields, and the order
over them is total.

**Why not the wall clock alone.** Two replicas disagree about the time, and one of them can step
backwards — a resynchronisation, a suspended laptop, a container with no clock source at boot. A
merge that compares wall clocks therefore has no order at all: it has an order that depends on
whose clock was wrong.

**Why the counter.** Within one replica the wall can stand still for several operations. The
counter carries the order the wall cannot, and `tick` holds at the greatest wall it has already
issued, so a wall that steps backwards cannot move a stamp backwards.

**Why the replica id.** Two replicas writing in the same millisecond with the same counter would
otherwise be unordered, and the merge would have to resolve by arrival — which is exactly the
dependence on delivery order the design exists to remove. With the id as the final field the
comparison never returns equal for distinct replicas, so the winner of a tie is a property of the
operations and not of the network.

**The consequence.** The tie is resolved by an identifier rather than by anything meaningful, so a
tie is arbitrary — but it is arbitrary *identically everywhere*, which is the property that
matters. `apps/api/test/convergence.test.js` asserts it by folding a tie in both orders.

---

## 2026-12-12 — Presence is delete-wins, and it is the one merge that ignores stamp order

**Decided.** A document's existence is a field of its own, every document type declares exactly
one, and `gone` beats `live` whatever the stamps say.

**The question.** A replica withdraws a document. Another replica, which had not yet heard, keeps
editing it and writes later. What does the pair converge to?

| Option | What happens | Why not |
| --- | --- | --- |
| **Delete-wins** | Gone, permanently | *Chosen* |
| Presence as a register | The later stamp wins | A stale `live` resurrects a withdrawn document, and whether it does depends on clock skew |
| Track what each replica had seen | A `live` that observed the `gone` could undo it | Needs causal metadata per document to answer a question nobody asked; and "undelete" is a feature, not a merge rule |

**Decided: delete-wins.** It is the only one of the three that converges without any record of what
a replica had already seen. The cost is that withdrawal is final, which is a real constraint and is
why it is stated in the schema as a field rather than hidden in the engine.

**Where it lives.** `apps/api/src/merge/presence.js`, in sixteen lines, with the asymmetry visible
on one branch rather than spread through the fold.

---

## 2026-12-12 — A map key that has been written stays present; clearing it is writing `null`

**Decided.** `map` fields hold registers under runtime keys. Removing a key is not an operation.
Setting it to `null` is.

**Why.** Add-and-remove over a set is a different merge from a maximum: a key removed on one
replica and written on another has no winner that a pair of stamps can name, and resolving it needs
either a record of removals or a record of what each replica had seen. Both are metadata that lives
beyond the state it describes.

**What this gives up.** The key space of a map only grows. A key written once and cleared is still
a key, and it still costs its entry in the state.

**Why that is the right trade here.** Every merge in the system is a maximum, so the whole fold is
order-independent by construction and the convergence check is a byte comparison rather than a
proof obligation. A `null` key and an absent key are distinguishable, which means "cleared" is
expressible without inventing a second mechanism.

---

## 2026-12-12 — The vocabulary is closed, and an unknown type fails at load

**Decided.** Three field kinds, five value types. A schema naming anything else does not compile,
and the error carries the list of what is known.

**Why fail rather than ignore.** A schema that loads with a field the engine does not understand
leaves a hole that is discovered when somebody writes to it — which is to say, in production, with
the write already accepted. Failing at load moves the discovery to the moment the schema is
introduced, where there is somebody to read the message.

**The same rule one level down.** An operation whose value the schema refuses raises rather than
being dropped. A silently discarded operation is a lost edit, and a lost edit does not raise
anything anywhere else either: it is a field that quietly holds the wrong value, found later by
someone comparing two replicas.

---

## 2026-12-12 — State is compared by canonical bytes, never by walking objects

**Decided.** "Two replicas agree" is a claim about one encoding: keys sorted, numbers constrained
to integers, no insertion order anywhere. Every convergence check compares that encoding.

**Why not a deep comparison.** A deep comparison has to decide what counts as equal, and every one
of those decisions is a place where a real difference can be declared irrelevant. Sorted-key
encoding has no such decisions: either the bytes match or they do not, and when they do not,
`compareStates` reports which path moved.

**Why integers only.** A float has several representations of the same value and arithmetic that
depends on evaluation order. Allowing one into the canonical form would mean two replicas holding
the same value and encoding it differently. The encoder refuses a non-integer rather than rounding
it.

**Why FNV-1a and not a cryptographic digest.** The fingerprint is a convenience for reading
reports; the comparison itself is on the full encoding. A 64-bit non-cryptographic hash is enough
to tell two states apart in a table, and the service has no dependency to pull in for it.

---

## 2026-12-12 — One authoritative stream per workspace, read by cursor

**Decided.** The service assigns each accepted operation the next sequence number in the workspace,
and a client reads forward from the cursor it reached.

**What this buys.** Causal delivery becomes a property of the stream: a client cannot hold
operation *n* without holding everything before it, so no client has to reconstruct the order of
dependencies. A page size of one and a page size of five hundred reach the same state, which
`apps/api/test/replication.test.js` asserts by comparing the two.

**What the cursor is not.** It is a position in this workspace's stream, not a vector and not a
timestamp. A cursor past the end is a 409 rather than an empty page, because a client that asks for
a position that does not exist has lost track of something, and answering it with silence would
hide that.

**The version vector is for comparison, not for delivery.** `sync/versionVector.js` summarises what
a replica holds as one counter per origin replica; it answers "is this replica behind, ahead or
concurrent" and it is what the footprint report measures. Delivery itself needs only the cursor.
