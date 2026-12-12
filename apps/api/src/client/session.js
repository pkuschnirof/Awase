/**
 * One exchange with the service: send what the outbox holds, then read the
 * stream forward from the cursor this replica reached. A session is a loop over
 * this, and running it twice with nothing to send changes nothing.
 */

export async function exchange(replica, transport, { limit = 500 } = {}) {
  const outgoing = replica.pending();
  let pushed = 0;
  if (outgoing.length > 0) {
    const response = await transport.push(outgoing);
    pushed = replica.retire([...response.accepted, ...response.duplicates]);
  }

  let integrated = 0;
  let remaining = 0;
  for (;;) {
    const page = await transport.pull(replica.cursor, limit);
    integrated += replica.integrate(page.ops);
    replica.cursor = page.cursor;
    remaining = page.remaining;
    if (page.ops.length === 0 || remaining === 0) break;
  }

  return { pushed, integrated, cursor: replica.cursor, remaining };
}

/** Runs exchanges until the replica has nothing to send and nothing to read. */
export async function drain(replica, transport, { limit = 500, maxRounds = 16 } = {}) {
  let rounds = 0;
  let last;
  do {
    rounds += 1;
    last = await exchange(replica, transport, { limit });
  } while ((last.pushed > 0 || last.integrated > 0 || last.remaining > 0) && rounds < maxRounds);
  return { ...last, rounds };
}
