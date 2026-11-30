import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function SharedReportView({ shareToken, onExitShare }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError('');
    apiRequest(`/api/reports/share/${encodeURIComponent(shareToken)}`)
      .then((data) => setReport(data.report))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [shareToken]);

  return (
    <section className="screen active">
      <div className="player-header">
        <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
        <div className="course-title">Employer Read-Only Competency Verification</div>
        <button className="btn small" style={{ marginLeft: 'auto' }} onClick={onExitShare}>
          Return to Udemy PCVL
        </button>
      </div>

      <div className="result-layout">
        <div className="result-card" style={{ textAlign: 'left' }}>
          {loading ? (
            <p>Loading verified competency report...</p>
          ) : error ? (
            <div style={{ textAlign: 'center', padding: 20 }}>
              <h2 style={{ color: '#9b1c1c' }}>Report Unavailable</h2>
              <p className="muted">{error}</p>
              <button className="btn primary" onClick={onExitShare}>Go to Home</button>
            </div>
          ) : (
            <>
              <div className="eyebrow">Consent-Controlled Practical Competency Report</div>
              <h1 style={{ margin: '8px 0 4px' }}>{report.learnerName} — {report.pathwayTitle}</h1>
              <p className="muted">
                Report <strong>{report.reportCode}</strong> · Scenario <strong>{report.scenario.code}</strong> (
                {report.scenario.title})
              </p>

              <div className="report-details">
                <div className="rline">
                  <strong>Course Status (BR-09)</strong>
                  <span>{report.courseCompleted ? 'Course Completed ✓' : `In Progress (${report.courseProgressPct}%)`}</span>
                </div>
                <div className="rline">
                  <strong>Practical Competency</strong>
                  <span className="status-pill pass">
                    {report.mentorVerifiedCompetency ? 'Mentor-Verified Practical Competency ✓' : report.competencyStatus}
                  </span>
                </div>
                <div className="rline">
                  <strong>Mentor Rubric Level</strong>
                  <span>
                    {report.mentorReview.overallLevel} / 4 ({report.mentorReview.decision}) · Signed by{' '}
                    {report.mentorReview.mentorName}
                  </span>
                </div>
                <div className="rline">
                  <strong>Verification Suite</strong>
                  <span>
                    {report.verification?.passedCount} / {report.verification?.totalCount} deterministic checks passed
                    ({report.session.recoveryTimeSeconds}s recovery)
                  </span>
                </div>
              </div>

              <h3 style={{ marginTop: 22 }}>Mentor Rubric Breakdown</h3>
              <p className="muted">
                Diagnosis: <strong>{report.mentorReview.scores.diagnosis}/4</strong> · Fix Quality:{' '}
                <strong>{report.mentorReview.scores.fixQuality}/4</strong> · Verification:{' '}
                <strong>{report.mentorReview.scores.verification}/4</strong> · Hygiene:{' '}
                <strong>{report.mentorReview.scores.hygiene}/4</strong>
              </p>
              <p><em>"{report.mentorReview.rubricNotes}"</em></p>

              <h3>Redacted Code Diff</h3>
              <pre className="diff-pre">{report.redactedDiff}</pre>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
