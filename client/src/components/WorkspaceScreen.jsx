import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

function formatTimer(seconds) {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export default function WorkspaceScreen({
  sessionBundle,
  onBundleUpdate,
  onVerificationSuccess,
  showToast
}) {
  const session = sessionBundle?.session;
  const scenario = sessionBundle?.scenario;
  const [envContent, setEnvContent] = useState(scenario?.initialEnvContent || '');
  const [centerTab, setCenterTab] = useState('editor'); // 'editor' | 'diff'
  const [busy, setBusy] = useState(false);
  const [simulatedLogs, setSimulatedLogs] = useState([]);
  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (!session?.expiresAt) return 45 * 60;
    return Math.max(0, Math.round((Date.parse(session.expiresAt) - Date.now()) / 1000));
  });

  useEffect(() => {
    if (scenario?.initialEnvContent) {
      setEnvContent(scenario.initialEnvContent);
    }
  }, [session?.id]);

  useEffect(() => {
    if (!session?.expiresAt) return undefined;
    const tick = setInterval(() => {
      setSecondsLeft(Math.max(0, Math.round((Date.parse(session.expiresAt) - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(tick);
  }, [session?.expiresAt]);

  if (!session || !scenario) return null;

  const selectedLogIndices = new Set((sessionBundle.selectedLogs || []).map((l) => l.log_line_index));
  const latestRun = sessionBundle.latestVerificationRun;
  const checks = latestRun?.checks || [
    { check_key: 'service_health', check_label: 'Service health', status: 'PENDING' },
    { check_key: 'api_endpoints', check_label: 'API endpoints', status: 'PENDING' },
    { check_key: 'db_read_write', check_label: 'Database read/write', status: 'PENDING' },
    { check_key: 'regression_checks', check_label: 'Regression checks', status: 'PENDING' }
  ];

  async function toggleLogEvidence(logLine) {
    if (session.evidenceLocked) {
      showToast('Evidence pack is locked.');
      return;
    }
    const alreadySelected = selectedLogIndices.has(logLine.index);
    try {
      const data = await apiRequest(`/api/lab/sessions/${session.id}/logs`, {
        method: 'POST',
        body: JSON.stringify({
          logLineIndex: logLine.index,
          action: alreadySelected ? 'unselect' : 'select',
          learnerNote: alreadySelected ? null : 'Identified startup database auth fault'
        })
      });
      onBundleUpdate({
        ...sessionBundle,
        selectedLogs: data.selectedLogs
      });
      showToast(alreadySelected ? 'Log removed from evidence.' : 'Log line pinned to Evidence Pack.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleSubmitFix() {
    setBusy(true);
    try {
      const updated = await apiRequest(`/api/lab/sessions/${session.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ envContent })
      });
      setSimulatedLogs(updated.simulatedLogs || []);
      onBundleUpdate(updated);
      if (updated.latestVerificationRun?.overallPassed) {
        showToast('Verification complete (4/4 passed). Evidence saved.');
        setTimeout(() => onVerificationSuccess(updated), 650);
      } else {
        showToast('Verification failed — check failed assertions and logs.');
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="workspace" className="screen active">
      <div className="lab-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
          <span style={{ borderLeft: '1px solid #555', paddingLeft: 14, fontSize: 12 }}>
            Practical Incident Lab / Session #{session.sessionCode}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="timer">◷ {formatTimer(secondsLeft)}</span>
          <button className="btn primary small" disabled={busy || session.evidenceLocked} onClick={handleSubmitFix}>
            {busy ? 'Running...' : 'Submit fix'}
          </button>
        </div>
      </div>

      <div className="workspace">
        <aside className="work-left">
          <h3>INCIDENT DETAILS</h3>
          <span className="severity">● {scenario.severity} SEVERITY</span>
          <p style={{ fontWeight: 700, color: '#fff', marginTop: 13 }}>{scenario.title}</p>
          <p>{scenario.description}</p>
          <p>
            <strong style={{ color: '#fff' }}>Your task</strong>
            <br />
            Investigate the startup logs, select failing evidence lines, identify the configuration issue and restore
            database connectivity.
          </p>
          <div className="hint">
            <strong>✦ AI hint</strong>
            <br />
            {scenario.aiHint}
          </div>
          <p style={{ marginTop: 18, color: '#c4a7ff', fontSize: 11 }}>
            Pinned Log Evidence: <strong>{selectedLogIndices.size}</strong>
          </p>
          <p style={{ marginTop: 12, color: '#999', fontSize: 10 }}>
            SANDBOX STATUS <span style={{ color: '#8de0b1', float: 'right' }}>● ISOLATED</span>
          </p>
        </aside>

        <main className="work-center">
          <div className="work-heading">
            <strong>PROJECT FILES / {scenario.targetFilePath}</strong>
            <span style={{ fontSize: 11, color: '#aeb0bd' }}>
              {session.evidenceLocked ? 'Evidence Locked' : 'Disposable copy · Plain-text safe inspection'}
            </span>
          </div>

          <div className="filebar">
            <span>▸ server</span>
            <span>▸ config</span>
            <button
              type="button"
              className="link"
              style={{ color: centerTab === 'editor' ? '#c4a7ff' : '#c5c7d0', fontWeight: 700 }}
              onClick={() => setCenterTab('editor')}
            >
              ● .env
            </button>
            <span>index.js</span>
            {sessionBundle.latestSubmission && (
              <button
                type="button"
                className="link"
                style={{ color: centerTab === 'diff' ? '#8ee0b5' : '#c5c7d0', marginLeft: 'auto' }}
                onClick={() => setCenterTab('diff')}
              >
                View Unified Diff
              </button>
            )}
          </div>

          {centerTab === 'editor' ? (
            <div className="editor">
              <div className="code-line">01 &nbsp; # Database configuration</div>
              <div className="code-line">02 &nbsp; # Update the invalid connection parameter</div>
              <div className="code-line">03</div>
              <textarea
                id="code-editor"
                spellCheck="false"
                value={envContent}
                onChange={(e) => setEnvContent(e.target.value)}
                disabled={session.evidenceLocked}
              />
            </div>
          ) : (
            <div className="editor">
              <pre className="diff-pre">{sessionBundle.latestSubmission?.unified_diff_redacted}</pre>
            </div>
          )}

          <div className="terminal">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span>TERMINAL / SERVER LOGS (Click a line to pin to LogEvidence)</span>
              <span style={{ color: '#989ba9' }}>{selectedLogIndices.size} selected</span>
            </div>
            {(scenario.initialLogs || []).map((logLine) => {
              const pinned = selectedLogIndices.has(logLine.index);
              return (
                <div
                  key={logLine.index}
                  className={`log-row ${pinned ? 'pinned' : ''}`}
                  onClick={() => toggleLogEvidence(logLine)}
                  title="Click to select/unselect as LogEvidence"
                >
                  <span className={logLine.level === 'error' ? 'err' : ''} style={logLine.level !== 'error' ? { color: '#8d91a0' } : undefined}>
                    {logLine.text}
                  </span>
                  <span className="pin-tag">{pinned ? '📌 Pinned' : '+ Pin evidence'}</span>
                </div>
              );
            })}

            {simulatedLogs.length > 0 && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid #2b2c36' }}>
                <div style={{ color: '#989ba9', marginBottom: 4 }}>VERIFICATION OUTPUT</div>
                {simulatedLogs.map((l) => (
                  <div key={l.index} className={l.level === 'error' ? 'err' : l.level === 'ok' ? 'ok' : ''}>
                    {l.text}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="work-actions">
            <span style={{ fontSize: 11, color: '#aeb0bd' }}>
              Changes are tracked in your session evidence (secrets auto-redacted).
            </span>
            <button className="btn primary small" disabled={busy || session.evidenceLocked} onClick={handleSubmitFix}>
              {busy ? 'Verifying...' : 'Run verification →'}
            </button>
          </div>
        </main>

        <aside className="work-right">
          <h3>VERIFICATION CHECKS</h3>
          <p style={{ fontSize: 11, color: '#aeb0bd' }}>Run after submitting your fix</p>
          <ul className="test-list">
            {checks.map((chk) => (
              <li key={chk.check_key} title={chk.detail_message || ''}>
                <div>
                  <div>{chk.check_label}</div>
                  {chk.detail_message && (
                    <small style={{ color: '#989ba9', display: 'block', marginTop: 2 }}>{chk.detail_message}</small>
                  )}
                </div>
                <span
                  className={
                    chk.status === 'PASSED' ? 'passed' : chk.status === 'FAILED' ? 'failed' : 'pending'
                  }
                >
                  {chk.status === 'PASSED' ? '✓ Passed' : chk.status === 'FAILED' ? '✖ Failed' : '○ Pending'}
                </span>
              </li>
            ))}
          </ul>
          <div className="ai-note" style={{ background: '#29263b', color: '#d5c7ff', marginTop: 20 }}>
            Your original repository is untouched. This session runs only in a disposable practice environment.
          </div>
        </aside>
      </div>
    </section>
  );
}
