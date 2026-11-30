import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function LabSetupScreen({
  course,
  activeSessionBundle,
  onSessionPrepared,
  onLaunchWorkspace,
  onViewResults,
  onExitLab,
  showToast
}) {
  const [repoUrl, setRepoUrl] = useState('');
  const [zipFile, setZipFile] = useState(null);
  const [zipError, setZipError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pastSessions, setPastSessions] = useState([]);

  useEffect(() => {
    apiRequest('/api/lab/sessions')
      .then((data) => setPastSessions(data.sessions || []))
      .catch(() => setPastSessions([]));
  }, [activeSessionBundle?.session?.id]);

  function selectZipFile(file) {
    setZipError('');
    if (!file) {
      setZipFile(null);
      return;
    }
    setZipFile(file);
  }

  function handleFileChosen(e) {
    const file = e.target.files?.[0] || null;
    selectZipFile(file);
  }

  function handleDrop(e) {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0] || null;
    if (file) selectZipFile(file);
  }

  async function handlePrepareLab() {
    setZipError('');
    if (!repoUrl.trim() && !zipFile) {
      showToast('Add a GitHub URL or choose a ZIP file to continue.');
      return;
    }
    setBusy(true);
    try {
      let bundle;
      if (zipFile) {
        const formData = new FormData();
        if (course?.id) formData.append('courseId', String(course.id));
        if (repoUrl.trim()) formData.append('repoUrl', repoUrl.trim());
        formData.append('projectZip', zipFile);
        bundle = await apiRequest('/api/lab/sessions', {
          method: 'POST',
          body: formData
        });
      } else {
        bundle = await apiRequest('/api/lab/sessions', {
          method: 'POST',
          body: JSON.stringify({
            courseId: course?.id,
            repoUrl: repoUrl.trim()
          })
        });
      }
      onSessionPrepared(bundle);
      showToast(`Project validated. Scenario ${bundle.scenario.code} assigned.`);
    } catch (err) {
      setZipError(err.message);
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resumeSession(sessionId) {
    try {
      const bundle = await apiRequest(`/api/lab/sessions/${sessionId}`);
      onSessionPrepared(bundle);
      if (bundle.session.evidenceLocked || bundle.latestVerificationRun?.overallPassed) {
        onViewResults(bundle);
      } else {
        onLaunchWorkspace();
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  const scenario = activeSessionBundle?.scenario;
  const currentStep = scenario ? 1 : 0;

  return (
    <section id="lab" className="screen active">
      <div className="lab-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
          <span style={{ borderLeft: '1px solid #555', paddingLeft: 15, fontSize: 13 }}>
            Practical Incident Lab
          </span>
        </div>
        <button
          className="btn small"
          style={{ background: 'transparent', color: '#fff', borderColor: '#777' }}
          onClick={onExitLab}
        >
          Exit lab
        </button>
      </div>

      <div className="lab-wrap">
        <div className="crumb" style={{ color: '#6a6f73' }}>
          Course › MongoDB Integration › <span style={{ color: '#1c1d1f' }}>Practical Incident Lab</span>
        </div>
        <h1 style={{ fontSize: 30, margin: '0 0 8px' }}>Test your debugging skills</h1>
        <p className="muted">
          Import your MERN project. An approved incident will be selected for your disposable practice copy.
        </p>

        <div className="steps">
          <div className={`step ${currentStep === 0 ? 'active' : 'done'}`}><b>1</b> Project</div>
          <div className="step-line" />
          <div className={`step ${currentStep === 1 ? 'active' : ''}`}><b>2</b> Scenario</div>
          <div className="step-line" />
          <div className="step"><b>3</b> Debug</div>
          <div className="step-line" />
          <div className="step"><b>4</b> Results</div>
        </div>

        <div className="lab-grid">
          <div className="panel">
            <h2>Register your MERN project</h2>
            <p className="muted">Connect a supported project. Your original files will not be modified.</p>
            <div className="field">
              <label htmlFor="repo-url">GitHub repository URL</label>
              <input
                id="repo-url"
                placeholder="https://github.com/username/mern-project"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
              />
            </div>
            <div style={{ textAlign: 'center', color: '#6a6f73', margin: 12 }}>or</div>
            <label
              className="dropzone"
              htmlFor="project-file"
              style={{ display: 'block', cursor: 'pointer' }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
            >
              <div style={{ fontSize: 28, color: 'var(--purple)' }}>⇧</div>
              <strong>Upload project ZIP</strong>
              <span className="supported">Drag and drop or browse files · MERN ZIP up to 25 MB</span>
              <input
                id="project-file"
                type="file"
                accept=".zip"
                style={{ display: 'none' }}
                onChange={handleFileChosen}
              />
              {zipFile && (
                <div id="file-name" className="supported" style={{ marginTop: 8 }}>
                  {zipFile.name} ({Math.max(1, Math.round(zipFile.size / 1024))} KB)
                </div>
              )}
            </label>
            {zipError && (
              <div
                role="alert"
                style={{
                  border: '1px solid #f5c2c7',
                  background: '#fde8e8',
                  color: '#9b1c1c',
                  padding: '10px 12px',
                  fontSize: 12,
                  marginBottom: 12
                }}
              >
                {zipError}
              </div>
            )}
            <div className="ai-note">
              <strong>🔒 Safe practice environment</strong>
              <br />
              Your project is copied into an isolated sandbox. Fault injection will never run against your original
              repository or live deployment.
            </div>
            <button
              className="btn primary wide"
              style={{ marginTop: 18 }}
              disabled={busy}
              onClick={handlePrepareLab}
            >
              {busy ? 'Provisioning sandbox...' : 'Prepare project & select scenario →'}
            </button>
          </div>

          <div>
            <div className="panel">
              <h3 style={{ margin: '0 0 10px' }}>How it works</h3>
              <p className="muted" style={{ lineHeight: 1.6 }}>
                1. We validate your project structure.
                <br />
                2. A disposable copy is prepared.
                <br />
                3. AI selects one approved incident.
                <br />
                4. You diagnose, fix and verify.
              </p>
              <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 13, marginTop: 12 }}>
                <strong>Supported stack</strong>
                <p className="muted" style={{ margin: '7px 0 0' }}>MongoDB · Express · React · Node.js</p>
              </div>
            </div>

            {scenario && (
              <div id="scenario-box" className="panel" style={{ marginTop: 15 }}>
                <div className="eyebrow">AI-selected scenario ({scenario.code})</div>
                <div className="scenario-card selected">
                  <div className="scenario-icon">⚡</div>
                  <div>
                    <h3 id="scenario-name">{scenario.title}</h3>
                    <p id="scenario-desc">{scenario.description}</p>
                    <p style={{ marginTop: 7, color: '#6a6f73' }}>
                      Difficulty: <strong>{scenario.difficulty}</strong> · {Math.round(scenario.timeLimitSeconds / 60)}{' '}
                      minutes
                    </p>
                  </div>
                </div>
                <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
                  Session #{activeSessionBundle.session.sessionCode} · Checksum:{' '}
                  <code>{activeSessionBundle.environment?.repo_checksum_before?.slice(0, 12)}...</code>
                </p>
                <button className="btn primary wide" onClick={onLaunchWorkspace}>
                  Launch practice workspace →
                </button>
              </div>
            )}

            {pastSessions.length > 0 && (
              <div className="panel" style={{ marginTop: 15 }}>
                <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Your recent lab sessions</h3>
                {pastSessions.slice(0, 4).map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 0',
                      borderBottom: '1px solid #eee'
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 13 }}>#{s.session_code}</strong>{' '}
                      <span className="muted" style={{ fontSize: 12 }}>{s.status}</span>
                    </div>
                    <button className="btn small" onClick={() => resumeSession(s.id)}>
                      Open
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
