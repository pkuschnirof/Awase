import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { convergenceVerdict, heaviest } from '../viewModel.js';

export default function Convergence() {
  const [documents, setDocuments] = useState(null);
  const [orders, setOrders] = useState(128);
  const [seed, setSeed] = useState(1);
  const [results, setResults] = useState({});
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api.documents().then((result) => {
      if (result.ok) setDocuments(result.data);
    });
  }, []);

  const rows = heaviest(documents, 12);

  async function run() {
    setRunning(true);
    const collected = {};
    for (const row of rows) {
      const result = await api.convergence(row.id, { orders, seed });
      collected[row.id] = result.ok ? result.data : null;
      setResults({ ...collected });
    }
    setRunning(false);
  }

  const checked = Object.values(results).filter(Boolean);
  const folds = checked.reduce((sum, r) => sum + r.orders, 0);
  const diverged = checked.filter((r) => r.divergences.length > 0);

  return (
    <section>
      <h2>Fold in every order</h2>
      <p className="muted">
        One document, one set of operations, many delivery orders. Every order has to produce the
        same canonical form.
      </p>

      <div className="controls">
        <label>
          orders
          <input
            type="number"
            min="1"
            max="2000"
            value={orders}
            onChange={(event) => setOrders(Number(event.target.value))}
          />
        </label>
        <label>
          seed
          <input
            type="number"
            value={seed}
            onChange={(event) => setSeed(Number(event.target.value))}
          />
        </label>
        <button type="button" onClick={run} disabled={running || rows.length === 0}>
          {running ? 'folding' : 'fold the heaviest 12'}
        </button>
      </div>

      {checked.length > 0 ? (
        <dl className="figures">
          <div>
            <dt>documents checked</dt>
            <dd>{checked.length}</dd>
          </div>
          <div>
            <dt>folds performed</dt>
            <dd>{folds}</dd>
          </div>
          <div>
            <dt>documents that disagreed</dt>
            <dd className={diverged.length > 0 ? 'bad' : undefined}>{diverged.length}</dd>
          </div>
        </dl>
      ) : null}

      <table>
        <thead>
          <tr>
            <th>document</th>
            <th className="right">ops</th>
            <th>verdict</th>
            <th>detail</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const verdict = convergenceVerdict(results[row.id]);
            return (
              <tr key={row.id}>
                <td>{row.id}</td>
                <td className="right">{row.ops}</td>
                <td className={verdict.state === 'diverged' ? 'bad' : undefined}>{verdict.state}</td>
                <td>
                  {verdict.detail}
                  {verdict.sequence ? (
                    <div className="code">{verdict.sequence.join(' ')}</div>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
