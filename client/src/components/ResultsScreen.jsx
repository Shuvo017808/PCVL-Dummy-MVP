import { useState } from 'react';
import { apiRequest } from '../api/client.js';

function formatDuration(sec) {
  const safe = Math.max(0, Number(sec || 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function ResultsScreen({
  user,
  sessionBundle,
  onBundleUpdate,
  onBackToCourse,
  onBackHome,
  onOpenAuthForMentor,
  onOpenSharedUrl,
  showToast
}) {
  const [showEvidence, setShowEvidence] = useState(false);
  const [scoreDiagnosis, setScoreDiagnosis] = useState(4);
  const [scoreFixQuality, setScoreFixQuality] = useState(4);
  const [scoreVerification, setScoreVerification] = useState(4);
  const [scoreHygiene, setScoreHygiene] = useState(4);
  const [rubricNotes, setRubricNotes] = useState(
    'Accurately isolated authSource=wrong_db root cause, applied clean non-destructive .env fix, and verified 4/4 checks.'
  );
  const [reviewBusy, setReviewBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [latestShareUrl, setLatestShareUrl] = useState('');

  if (!sessionBundle?.session) return null;
  const { session, scenario, selectedLogs, events, latestSubmission, latestVerificationRun, mentorReview, report } =
    sessionBundle;

  const passedCount = latestVerificationRun?.passedCount ?? 0;
  const totalCount = latestVerificationRun?.totalCount ?? 4;
  const passPct = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;
  const isMentor = user?.role === 'MENTOR' || user?.role === 'ADMIN';
  const isOwner = user?.id === session.userId;

  async function submitMentorDecision(decision) {
    setReviewBusy(true);
    try {
      const updated = await apiRequest(`/api/mentor/sessions/${session.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          scoreDiagnosis: Number(scoreDiagnosis),
          scoreFixQuality: Number(scoreFixQuality),
          scoreVerification: Number(scoreVerification),
          scoreHygiene: Number(scoreHygiene),
          rubricNotes
        })
      });
      onBundleUpdate(updated);
      showToast(`Mentor review recorded (${decision}).`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setReviewBusy(false);
    }
  }

  async function createShareLink() {
    if (!report?.id) return;
    setShareBusy(true);
    try {
      const data = await apiRequest(`/api/reports/${report.id}/share`, {
        method: 'POST',
        body: JSON.stringify({ expiresInDays: 7 })
      });
      const fullUrl = `${window.location.origin}${data.sharePath}`;
      setLatestShareUrl(fullUrl);
      const refreshed = await apiRequest(`/api/lab/sessions/${session.id}`);
      onBundleUpdate(refreshed);
      showToast('Consent-controlled employer share link generated.');
    } catch (err) {
      showToast(err.message);
    } finally {
      setShareBusy(false);
    }
  }

  async function revokeShareLink() {
    if (!report?.id) return;
    setShareBusy(true);
    try {
      await apiRequest(`/api/reports/${report.id}/share`, { method: 'DELETE' });
      setLatestShareUrl('');
      const refreshed = await apiRequest(`/api/lab/sessions/${session.id}`);
      onBundleUpdate(refreshed);
      showToast('Share link revoked immediately.');
    } catch (err) {
      showToast(err.message);
    } finally {
      setShareBusy(false);
    }
  }

  return (
    <section id="results" className="screen active">
      <div className="player-header">
        <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
        <div className="course-title">Practical Incident Lab · Session #{session.sessionCode}</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button
            className="btn small"
            style={{ background: 'transparent', color: '#fff', borderColor: '#555' }}
            onClick={onBackHome}
          >
            Home
          </button>
          <button className="btn small" onClick={onBackToCourse}>
            Back to course
          </button>
        </div>
      </div>

      <div className="result-layout">
        <div className="result-card">
          <div className="success-icon">✓</div>
          <div className="eyebrow">Automated verification complete</div>
          <h1 style={{ fontSize: 29, margin: '8px 0' }}>Your fix passed the checks</h1>
          <p className="muted">
            The disposable application recovered successfully. Your evidence has been saved for review.
          </p>

          <div className="result-grid">
            <div className="metric">
              <strong style={{ color: '#1e7a46' }}>{passedCount} / {totalCount}</strong>
              <span>Tests passed</span>
            </div>
            <div className="metric">
              <strong>{formatDuration(session.recoveryTimeSeconds)}</strong>
              <span>Recovery time</span>
            </div>
            <div className="metric">
              <strong>{session.attemptCount}</strong>
              <span>Submission</span>
            </div>
            <div className="metric">
              <strong>{passPct}%</strong>
              <span>Checks passed</span>
            </div>
          </div>

          <div className="report-details">
            <div className="rline">
              <strong>Scenario</strong>
              <span>{scenario.code} · {scenario.title}</span>
            </div>
            <div className="rline">
              <strong>Evidence captured</strong>
              <span>
                {events.length} events, {selectedLogs.length} log line(s), redacted diff, 4 check results
              </span>
            </div>
            <div className="rline">
              <strong>Original project</strong>
              <span style={{ color: '#1e7a46', fontWeight: 700 }}>Unchanged ✓</span>
            </div>
            <div className="rline">
              <strong>Course status (BR-09)</strong>
              <span>
                {session.courseCompleted ? 'Course Completed ✓' : `In Progress (${session.courseProgressPct}%)`}
              </span>
            </div>
            <div className="rline">
              <strong>Mentor review</strong>
              {mentorReview ? (
                <span className={`status-pill ${mentorReview.decision === 'PASS' ? 'pass' : 'rev'}`}>
                  {mentorReview.decision === 'PASS'
                    ? `Mentor-Verified (${mentorReview.overall_level}/4)`
                    : `Revision Required (${mentorReview.overall_level}/4)`}
                </span>
              ) : (
                <span className="status-pill">Pending mentor sign-off</span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 23 }}>
            <button className="btn primary" onClick={() => setShowEvidence((v) => !v)}>
              {showEvidence ? 'Hide evidence report' : 'View evidence report'}
            </button>
            <button className="btn" onClick={onBackToCourse}>Return to course</button>
          </div>

          {showEvidence && (
            <div className="evidence-box">
              <h3>Immutable Evidence Pack ({session.sessionCode})</h3>
              <p className="muted" style={{ fontSize: 12 }}>
                SHA-256 Lock: <code>{session.evidenceHash || 'Pending'}</code>
              </p>

              <h4>1. Selected Log Evidence ({selectedLogs.length})</h4>
              {selectedLogs.length === 0 ? (
                <p className="muted">No specific error log lines were pinned.</p>
              ) : (
                <ul>
                  {selectedLogs.map((l) => (
                    <li key={l.id}><code>{l.log_text}</code></li>
                  ))}
                </ul>
              )}

              <h4>2. Redacted Unified Code Diff</h4>
              <pre className="diff-pre">{latestSubmission?.unified_diff_redacted || 'No diff recorded'}</pre>

              <h4 style={{ marginTop: 14 }}>3. Session Timeline ({events.length} events)</h4>
              <ul style={{ fontSize: 12 }}>
                {events.map((ev) => (
                  <li key={ev.id}>
                    <strong>{ev.event_type}</strong> — <span className="muted">{ev.created_at}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Mentor Rubric Sign-Off Section */}
          <div className="evidence-box">
            <h3>Mentor 4-Level Rubric Review (1=Novice to 4=Job-Ready)</h3>
            {isMentor ? (
              <div>
                <div className="rubric-grid">
                  {[
                    ['Root Cause Diagnosis', scoreDiagnosis, setScoreDiagnosis],
                    ['Fix Quality & Safety', scoreFixQuality, setScoreFixQuality],
                    ['Verification Rigor', scoreVerification, setScoreVerification],
                    ['Secrets & Hygiene', scoreHygiene, setScoreHygiene]
                  ].map(([label, val, setter]) => (
                    <div className="field" key={label} style={{ marginBottom: 4 }}>
                      <label>{label}</label>
                      <select value={val} onChange={(e) => setter(Number(e.target.value))}>
                        <option value={1}>1 - Novice</option>
                        <option value={2}>2 - Developing</option>
                        <option value={3}>3 - Competent</option>
                        <option value={4}>4 - Job-Ready</option>
                      </select>
                    </div>
                  ))}
                </div>
                <div className="field">
                  <label>Mentor rubric notes</label>
                  <textarea
                    rows={2}
                    value={rubricNotes}
                    onChange={(e) => setRubricNotes(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    className="btn primary"
                    disabled={reviewBusy}
                    onClick={() => submitMentorDecision('PASS')}
                  >
                    Approve &amp; Issue Report (PASS)
                  </button>
                  <button
                    className="btn"
                    disabled={reviewBusy}
                    onClick={() => submitMentorDecision('NEEDS_REVISION')}
                  >
                    Request Revision
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {mentorReview ? (
                  <p>
                    <strong>Verdict:</strong> {mentorReview.decision} (Level {mentorReview.overall_level}/4) by{' '}
                    {mentorReview.mentor_name} — <em>"{mentorReview.rubric_notes}"</em>
                  </p>
                ) : (
                  <p className="muted" style={{ marginBottom: 10 }}>
                    Automated verification does not grant final competency certification. A Mentor must inspect the
                    Evidence Pack and sign off.
                  </p>
                )}
                <button className="btn small" onClick={onOpenAuthForMentor}>
                  Sign in as Demo Mentor (mentor@pcvl.demo) to review
                </button>
              </div>
            )}
          </div>

          {/* Consent-Controlled Competency Report Sharing */}
          {report && report.competencyStatus === 'ISSUED' && (
            <div className="share-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div className="eyebrow">Consent-Controlled Competency Report</div>
                  <strong>{report.reportCode} · Status: {report.competencyStatus}</strong>
                </div>
                {isOwner && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn primary small" disabled={shareBusy} onClick={createShareLink}>
                      {report.shareActive ? 'Regenerate Share Link' : 'Generate Employer Share Link'}
                    </button>
                    {report.shareActive && (
                      <button className="btn small" disabled={shareBusy} onClick={revokeShareLink}>
                        Revoke Share Link
                      </button>
                    )}
                  </div>
                )}
              </div>

              {latestShareUrl && (
                <div style={{ marginTop: 12 }}>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
                    Shareable read-only employer link (redacted, time-limited):
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      readOnly
                      value={latestShareUrl}
                      style={{ flex: 1, minWidth: 220, padding: '8px 10px', border: '1px solid #d1d7dc' }}
                    />
                    <button
                      className="btn small"
                      onClick={() => {
                        const token = new URL(latestShareUrl).searchParams.get('share');
                        if (token) onOpenSharedUrl(token);
                      }}
                    >
                      Preview Employer View
                    </button>
                  </div>
                </div>
              )}

              {!latestShareUrl && report.shareActive && (
                <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                  Active share token prefix <code>{report.shareTokenPrefix}...</code> (expires{' '}
                  {new Date(report.shareExpiresAt).toLocaleDateString()}).
                </p>
              )}
              {report.shareRevokedAt && !report.shareActive && (
                <p style={{ color: '#9b1c1c', fontSize: 12, marginTop: 8 }}>
                  Previous share link revoked at {new Date(report.shareRevokedAt).toLocaleString()}.
                </p>
              )}
            </div>
          )}
        </div>

        <p className="muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 14 }}>
          Automated verification is not final competency certification. A mentor decision is required.
        </p>
      </div>
    </section>
  );
}
