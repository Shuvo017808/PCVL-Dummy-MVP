import { useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function AuthScreen({ initialMode = 'login', onAuthSuccess, onNavigate, showToast }) {
  const [authMode, setAuthMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body = authMode === 'login' ? { email, password } : { email, password, fullName };
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(body)
      });
      showToast(authMode === 'login' ? `Welcome back, ${data.user.fullName}.` : 'Account created.');
      await onAuthSuccess(data);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoCredentials(role) {
    setAuthMode('login');
    if (role === 'MENTOR') {
      setEmail('mentor@pcvl.demo');
      setPassword('MentorDemo#2026');
      showToast('Filled Demo Mentor credentials (mentor@pcvl.demo).');
    } else {
      setEmail('learner@pcvl.demo');
      setPassword('LearnerDemo#2026');
      showToast('Filled Demo Learner credentials (learner@pcvl.demo).');
    }
  }

  return (
    <section id="auth" className="screen active">
      <div className="auth-shell">
        <div className="auth-left">
          <div className="auth-form-box">
            <div className="brand" style={{ marginBottom: 35 }}>udemy<span>.</span></div>
            <div id="auth-title">
              {authMode === 'login' ? (
                <>
                  <h1>Log in to your account</h1>
                  <p className="muted">Continue your learning journey.</p>
                </>
              ) : (
                <>
                  <h1>Create your account</h1>
                  <p className="muted">Start learning with Udemy today.</p>
                </>
              )}
            </div>
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="auth-email">Email</label>
                <input
                  id="auth-email"
                  type="email"
                  placeholder="name@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="auth-password">Password</label>
                <input
                  id="auth-password"
                  type="password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {authMode === 'signup' && (
                <div id="signup-extra" className="field">
                  <label htmlFor="auth-fullname">Full name</label>
                  <input
                    id="auth-fullname"
                    type="text"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
              )}
              <button className="btn primary wide" type="submit" disabled={submitting} id="auth-submit">
                {submitting ? 'Please wait...' : authMode === 'login' ? 'Log in' : 'Sign up'}
              </button>
            </form>

            <div className="switch">
              <span>{authMode === 'login' ? "Don't have an account?" : 'Already have an account?'}</span>{' '}
              <button
                type="button"
                className="link"
                onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
              >
                {authMode === 'login' ? 'Sign up' : 'Log in'}
              </button>
            </div>
            <div className="switch">
              <button type="button" className="link" onClick={() => onNavigate('home')}>
                ← Back to home
              </button>
            </div>

            <div className="demo-helper">
              <strong>Demo Evaluation Accounts</strong>
              <div className="muted" style={{ margin: '4px 0 8px' }}>
                Authenticated JWT login for evaluation (RBAC enforced server-side):
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn small" onClick={() => fillDemoCredentials('LEARNER')}>
                  Fill Demo Learner
                </button>
                <button type="button" className="btn small" onClick={() => fillDemoCredentials('MENTOR')}>
                  Fill Demo Mentor Credentials
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="auth-right">
          <div className="auth-illustration">
            <div className="laptop">
              <div className="laptop-screen">
                <div className="code-purple">&lt; learn /&gt;</div>
                <br />
                <div>const skills = [</div>
                <div className="code-green">  "React", "Node.js",</div>
                <div className="code-green">  "MongoDB", "Debugging"</div>
                <div>];</div>
                <br />
                <div className="code-purple">buildYourFuture(skills);</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
