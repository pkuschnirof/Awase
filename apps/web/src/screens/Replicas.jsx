import { useEffect, useState } from 'react';

import { api } from '../api.js';
import { formatShare, replicaRows } from '../viewModel.js';

export default function Replicas() {
  const [payload, setPayload] = useState(null);
  const [schema, setSchema] = useState(null);

  useEffect(() => {
    api.replicas().then((result) => {
      if (result.ok) setPayload(result.data);
    });
    api.schema().then((result) => {
      if (result.ok) setSchema(result.data);
    });
  }, []);

  const rows = replicaRows(payload);

  return (
    <div className="split">
      <section>
        <h2>Replicas that have written</h2>
        <p className="muted">
          One counter per replica. Together they are the version vector of the workspace.
        </p>
        <table>
          <thead>
            <tr>
              <th>replica</th>
              <th className="right">ops</th>
              <th className="right">share</th>
              <th>weight</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.replica}>
                <td>{row.replica}</td>
                <td className="right">{row.ops}</td>
                <td className="right">{formatShare(row.share)}</td>
                <td>
                  <span className="bar" style={{ width: `${Math.round(row.share * 100)}%` }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {payload ? <p className="muted">stream cursor {payload.cursor}</p> : null}
      </section>

      <section>
        <h2>Declared shape</h2>
        {schema ? (
          <>
            <p className="muted">
              {schema.name} revision {schema.revision}
            </p>
            {schema.documents.map((type) => (
              <div key={type.type}>
                <h3>{type.type}</h3>
                <table>
                  <thead>
                    <tr>
                      <th>field</th>
                      <th>kind</th>
                      <th>holds</th>
                    </tr>
                  </thead>
                  <tbody>
                    {type.fields.map((field) => (
                      <tr key={field.name}>
                        <td>{field.name}</td>
                        <td>{field.kind}</td>
                        <td>
                          {field.values ? field.values.join(' | ') : (field.of ?? <span className="muted">--</span>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        ) : (
          <p className="muted">Loading.</p>
        )}
      </section>
    </div>
  );
}
