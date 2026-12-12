/** Counters the service keeps. Reported as a metric, not written to a log line. */

export class Registry {
  constructor() {
    this.counters = new Map();
  }

  add(name, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
    return this.counters.get(name);
  }

  get(name) {
    return this.counters.get(name) ?? 0;
  }

  snapshot() {
    const out = {};
    for (const name of [...this.counters.keys()].sort()) out[name] = this.counters.get(name);
    return out;
  }

  reset() {
    this.counters.clear();
  }
}
