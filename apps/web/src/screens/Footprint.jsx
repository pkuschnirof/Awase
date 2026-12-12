import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { formatBytes, formatShare, metadataRows, stateShare } from '../viewModel.js';

export default function Footprint() {
  const [metrics, setMetrics] = useState(null);

  useEffect(() => {
    api.metrics().then((result) => {
      if (result.ok) setMetrics(result.data);
    });
  }, []);

  const rows = metadataRows(metrics);
  const perDocument = [...(metrics?.metadata?.perDocument ?? [])]
    .sort((a, b) => b.opBytes - a.opBytes)
    .slice(0, 20);
  const counters = Object.entries(metrics?.counters ?? {});

  return (
    <div className="split">
      <section>
        <h2>What the workspace holds</h2>
        <table>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="right">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {metrics ? (
          <p className="muted">
            {formatShare(stateShare(metrics))} of the bytes held are the state a reader needs.
          </p>
        ) : null}

        <h3>Service counters</h3>
        <table>
          <tbody>
            {counters.map(([name, value]) => (
              <tr key={name}>
                <td>{name}</td>
                <td className="right">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>Per document</h2>
        <table>
          <thead>
            <tr>
              <th>document</th>
              <th className="right">ops</th>
              <th className="right">state</th>
              <th className="right">operations</th>
              <th className="right">state share</th>
            </tr>
          </thead>
          <tbody>
            {perDocument.map((doc) => (
              <tr key={doc.doc}>
                <td>{doc.doc}</td>
                <td className="right">{doc.ops}</td>
                <td className="right">{formatBytes(doc.stateBytes)}</td>
                <td className="right">{formatBytes(doc.opBytes)}</td>
                <td className="right">{formatShare(doc.stateShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
