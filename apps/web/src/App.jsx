import { useCallback, useEffect, useState } from 'react';

import { api, BASE } from './api.js';
import Documents from './screens/Documents.jsx';
import Replicas from './screens/Replicas.jsx';
import Convergence from './screens/Convergence.jsx';
import Footprint from './screens/Footprint.jsx';

const TABS = [
  { id: 'documents', label: 'Documents' },
  { id: 'replicas', label: 'Replicas' },
  { id: 'convergence', label: 'Convergence' },
  { id: 'footprint', label: 'Footprint' },
];

export default function App() {
  const [tab, setTab] = useState('documents');
  const [health, setHealth] = useState(null);
  const [failure, setFailure] = useState(null);

  const refresh = useCallback(async () => {
    const result = await api.health();
    if (result.ok) {
      setHealth(result.data);
      setFailure(null);
    } else {
      setHealth(null);
      setFailure(result.error);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="shell">
      <header>
        <h1>Awase</h1>
        <div className="status">
          {health ? (
            <>
              <span className="pill">{health.workspace}</span>
              <span className="pill">{health.protocol}</span>
              <span className="pill">cursor {health.cursor}</span>
            </>
          ) : (
            <span className="pill pill-off">not connected</span>
          )}
          <button type="button" onClick={refresh}>
            refresh
          </button>
        </div>
      </header>

      {failure ? (
        <section className="failure">
          <h2>{failure.what}</h2>
          <p className="code">{failure.code}</p>
          {failure.why ? <p>{failure.why}</p> : null}
          <p className="fix">{failure.fix}</p>
          <p className="muted">pointed at {BASE}</p>
        </section>
      ) : (
        <>
          <nav>
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={tab === entry.id ? 'tab tab-on' : 'tab'}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </nav>

          <main>
            {tab === 'documents' ? <Documents /> : null}
            {tab === 'replicas' ? <Replicas /> : null}
            {tab === 'convergence' ? <Convergence /> : null}
            {tab === 'footprint' ? <Footprint /> : null}
          </main>
        </>
      )}
    </div>
  );
}
