import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { fieldRows, heaviest, provenanceRows, summariseDocuments } from '../viewModel.js';

export default function Documents() {
  const [payload, setPayload] = useState(null);
  const [selected, setSelected] = useState(null);
  const [document, setDocument] = useState(null);

  useEffect(() => {
    api.documents().then((result) => {
      if (result.ok) setPayload(result.data);
    });
  }, []);

  useEffect(() => {
    if (!selected) {
      setDocument(null);
      return;
    }
    api.document(selected).then((result) => {
      setDocument(result.ok ? result.data : null);
    });
  }, [selected]);

  const summary = summariseDocuments(payload);
  const rows = heaviest(payload, 25);

  return (
    <div className="split">
      <section>
        <h2>Workspace</h2>
        <dl className="figures">
          <div>
            <dt>documents</dt>
            <dd>{summary.total}</dd>
          </div>
          <div>
            <dt>visible</dt>
            <dd>{summary.visible}</dd>
          </div>
          <div>
            <dt>withdrawn</dt>
            <dd>{summary.withdrawn}</dd>
          </div>
          <div>
            <dt>operations</dt>
            <dd>{summary.ops}</dd>
          </div>
        </dl>

        <table>
          <thead>
            <tr>
              <th>document</th>
              <th>type</th>
              <th className="right">ops</th>
              <th>state</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={selected === row.id ? 'row-on' : undefined}
                onClick={() => setSelected(row.id)}
              >
                <td>
                  <button type="button" className="link">
                    {row.id}
                  </button>
                </td>
                <td>{row.type}</td>
                <td className="right">{row.ops}</td>
                <td>{row.visible ? 'live' : 'withdrawn'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>{selected ?? 'Pick a document'}</h2>
        {document ? (
          <>
            <table>
              <thead>
                <tr>
                  <th>field</th>
                  <th>value</th>
                </tr>
              </thead>
              <tbody>
                {fieldRows(document).map((row) => (
                  <tr key={row.path}>
                    <td>{row.path}</td>
                    <td>{row.value === null ? <span className="muted">unset</span> : String(row.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Who wrote what</h3>
            <table>
              <thead>
                <tr>
                  <th>field</th>
                  <th>replica</th>
                  <th className="right">instant</th>
                  <th className="right">counter</th>
                </tr>
              </thead>
              <tbody>
                {provenanceRows(document).map((row) => (
                  <tr key={row.path}>
                    <td>{row.path}</td>
                    <td>{row.replica}</td>
                    <td className="right">{row.wall}</td>
                    <td className="right">{row.counter}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="muted">
            {selected ? 'The service does not hold that document.' : 'Nothing selected.'}
          </p>
        )}
      </section>
    </div>
  );
}
