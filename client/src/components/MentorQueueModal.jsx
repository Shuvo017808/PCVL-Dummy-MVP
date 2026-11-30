import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function MentorQueueModal({ onClose, onSelectSession, showToast }) {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/mentor/sessions')
      .then((data) => setSessions(data.sessions || []))
      .catch((err) => showToast(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Mentor Review Queue">
      <div className="modal-card" style={{ width: 'min(680px, 100%)' }}>
        <div className="modal-head">
          <h3>Mentor Verification Queue</h3>
          <button className="btn small ghost" onClick={onClose}>✕</button>
        </div>
        {loading ? (
          <p className="muted">Loading sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="muted">No learner incident sessions submitted yet.</p>
        ) : (
          <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
            {sessions.map((s) => (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 0',
                  borderBottom: '1px solid #e5e7eb',
                  gap: 12
                }}
              >
                <div>
                  <strong>#{s.session_code}</strong> — {s.learner_name} ({s.scenario_code})
                  <div className="muted" style={{ fontSize: 12 }}>
                    Status: <strong>{s.status}</strong> · Decision: {s.latest_decision || 'Pending sign-off'}
                  </div>
                </div>
                <button
                  className="btn primary small"
                  onClick={async () => {
                    try {
                      const bundle = await apiRequest(`/api/lab/sessions/${s.id}`);
                      onSelectSession(bundle);
                    } catch (err) {
                      showToast(err.message);
                    }
                  }}
                >
                  Inspect &amp; Review
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
