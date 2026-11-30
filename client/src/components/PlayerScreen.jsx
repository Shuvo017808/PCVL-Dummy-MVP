import { useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function PlayerScreen({
  course,
  enrollment,
  onEnrollmentUpdate,
  onBackToCourse,
  onLaunchLab,
  showToast
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedLesson, setSelectedLesson] = useState('Introduction to the MERN Stack');
  const [quizAnswer, setQuizAnswer] = useState('');
  const [repoSubUrl, setRepoSubUrl] = useState('');
  const [assignmentNotes, setAssignmentNotes] = useState('');
  const progressPct = enrollment?.progress_pct ?? 34;

  async function updateProgress(nextPct, message) {
    if (!course) return;
    try {
      const data = await apiRequest(`/api/courses/${course.id}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPct: nextPct })
      });
      onEnrollmentUpdate(data.enrollment);
      if (message) showToast(message);
    } catch (err) {
      showToast(err.message);
    }
  }

  function loadVideoLesson(title) {
    setSelectedLesson(title);
    setActiveTab('overview');
  }

  return (
    <section id="player" className="screen active">
      <div className="player-header">
        <button
          className="btn small"
          style={{ background: 'transparent', color: 'white', borderColor: '#555' }}
          onClick={onBackToCourse}
        >
          ← Course
        </button>
        <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
        <div className="course-title">{course?.title || 'Complete MERN Stack Development'}</div>
        <div style={{ marginLeft: 'auto', fontSize: 12, color: '#ddd', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span>
            Your progress: <strong>{progressPct}%</strong>
            {enrollment?.course_completed ? ' (Course Completed)' : ''}
          </span>
          {!enrollment?.course_completed && (
            <button
              className="btn small"
              style={{ background: 'transparent', color: '#fff', borderColor: '#666' }}
              onClick={() => updateProgress(100, 'Course lessons marked complete (Competency requires Mentor sign-off).')}
            >
              Mark 100%
            </button>
          )}
        </div>
      </div>

      <div className="player-layout">
        <main className="player-main">
          {activeTab === 'overview' && (
            <div id="player-stage" className="video-stage">
              <div className="video-screen">
                <div className="video-code">
                  01 &nbsp; import express from 'express';
                  <br />
                  02 &nbsp; const app = express();
                  <br />
                  03 &nbsp; app.use(express.json());
                  <br />
                  04 &nbsp; // Connect your database
                  <br />
                  05 &nbsp; app.listen(PORT);
                </div>
                <div className="play-circle">▶</div>
              </div>
            </div>
          )}

          <div className="player-content">
            <h2 id="player-item-title">
              {activeTab === 'overview'
                ? selectedLesson
                : activeTab === 'quiz'
                  ? 'MERN Fundamentals Quiz'
                  : activeTab === 'assignment'
                    ? 'Assignment: Build a REST API'
                    : 'Practice Test: Backend Fundamentals'}
            </h2>

            <div className="tabs">
              {['overview', 'quiz', 'assignment', 'practice'].map((tab) => (
                <button
                  key={tab}
                  className={`tab ${activeTab === tab ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

            <div id="player-panel">
              {activeTab === 'overview' && (
                <>
                  <p className="muted">
                    Welcome to the course. In this lesson, you will understand how MongoDB, Express, React and Node.js
                    work together.
                  </p>
                  <button className="btn primary" onClick={() => setActiveTab('quiz')}>
                    Continue learning
                  </button>
                </>
              )}

              {activeTab === 'quiz' && (
                <div className="quizbox">
                  <div className="eyebrow">Knowledge check · 1 of 5 questions</div>
                  <div className="question">
                    Which component of the MERN stack is responsible for storing application data?
                  </div>
                  {['MongoDB', 'Express', 'React', 'Node.js'].map((opt) => (
                    <label key={opt} className="answer">
                      <input
                        type="radio"
                        name="q1"
                        checked={quizAnswer === opt}
                        onChange={() => setQuizAnswer(opt)}
                      />{' '}
                      {opt}
                    </label>
                  ))}
                  <button
                    className="btn primary"
                    onClick={() => {
                      if (!quizAnswer) {
                        showToast('Select an answer first.');
                        return;
                      }
                      const next = Math.max(progressPct, 55);
                      updateProgress(
                        next,
                        quizAnswer === 'MongoDB' ? 'Correct! Progress saved.' : 'Answer saved for this demo quiz.'
                      );
                    }}
                  >
                    Submit answer
                  </button>
                </div>
              )}

              {activeTab === 'assignment' && (
                <div className="assignmentbox">
                  <div className="eyebrow">Practical assignment · Estimated time 30 minutes</div>
                  <h3>Create a task management API</h3>
                  <p className="muted">
                    Build REST endpoints to create, read, update and delete tasks using Express and MongoDB.
                  </p>
                  <ul>
                    <li>Implement GET and POST endpoints</li>
                    <li>Validate incoming request data</li>
                    <li>Connect the API to MongoDB</li>
                  </ul>
                  <div className="field">
                    <label>GitHub repository or submission link</label>
                    <input
                      placeholder="https://github.com/username/project"
                      value={repoSubUrl}
                      onChange={(e) => setRepoSubUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Notes for instructor</label>
                    <textarea
                      rows={3}
                      placeholder="Describe your implementation..."
                      value={assignmentNotes}
                      onChange={(e) => setAssignmentNotes(e.target.value)}
                    />
                  </div>
                  <button
                    className="btn primary"
                    onClick={() => updateProgress(Math.max(progressPct, 75), 'Assignment submitted.')}
                  >
                    Submit assignment
                  </button>
                </div>
              )}

              {activeTab === 'practice' && (
                <div className="practicebox">
                  <div className="eyebrow">Practice test · 10 questions</div>
                  <h3>Check your understanding</h3>
                  <p className="muted">
                    A self-paced practice test covering Express, REST APIs and MongoDB integration.
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '14px 0',
                      borderTop: '1px solid #ddd',
                      borderBottom: '1px solid #ddd'
                    }}
                  >
                    <span>Questions</span>
                    <strong>10</strong>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '14px 0',
                      borderBottom: '1px solid #ddd'
                    }}
                  >
                    <span>Time limit</span>
                    <strong>20 minutes</strong>
                  </div>
                  <button
                    className="btn primary"
                    style={{ marginTop: 18 }}
                    onClick={() => updateProgress(Math.max(progressPct, 90), 'Practice test recorded.')}
                  >
                    Start practice test
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>

        <aside className="player-sidebar">
          <div className="sidebar-title">
            <h3>Course content</h3>
            <small className="muted">12 sections · 86 lectures · 42h 15m</small>
            <div style={{ height: 5, background: '#e5e7eb', marginTop: 12 }}>
              <div style={{ height: 5, width: `${progressPct}%`, background: 'var(--purple)' }} />
            </div>
          </div>

          <div className="section-unit">
            <div className="unit-head">
              Section 1: Getting Started <small style={{ fontWeight: 400 }}>· 4 / 8</small>
            </div>
            <button
              className={`lesson ${activeTab === 'overview' && selectedLesson === 'Introduction to the MERN Stack' ? 'selected' : ''}`}
              onClick={() => loadVideoLesson('Introduction to the MERN Stack')}
            >
              <span className="kind">▶ Video</span>
              <span className="lesson-name">Introduction to the MERN Stack</span>
              <small>08:42</small>
            </button>
            <button
              className={`lesson ${activeTab === 'overview' && selectedLesson === 'How the MERN architecture works' ? 'selected' : ''}`}
              onClick={() => loadVideoLesson('How the MERN architecture works')}
            >
              <span className="kind">▶ Video</span>
              <span className="lesson-name">How the MERN architecture works</span>
              <small>12:10</small>
            </button>
            <button
              className={`lesson ${activeTab === 'quiz' ? 'selected' : ''}`}
              onClick={() => setActiveTab('quiz')}
            >
              <span className="kind">▤ Quiz</span>
              <span className="lesson-name">MERN Fundamentals Quiz</span>
              <small>5 Q</small>
            </button>
            <button
              className={`lesson ${activeTab === 'assignment' ? 'selected' : ''}`}
              onClick={() => setActiveTab('assignment')}
            >
              <span className="kind">▧ Assignment</span>
              <span className="lesson-name">Create your first API</span>
              <small>30m</small>
            </button>
          </div>

          <div className="section-unit">
            <div className="unit-head">Section 2: Backend Development</div>
            <button
              className={`lesson ${activeTab === 'overview' && selectedLesson === 'Building REST APIs with Express' ? 'selected' : ''}`}
              onClick={() => loadVideoLesson('Building REST APIs with Express')}
            >
              <span className="kind">▶ Video</span>
              <span className="lesson-name">Building REST APIs with Express</span>
              <small>16:25</small>
            </button>
            <button
              className={`lesson ${activeTab === 'practice' ? 'selected' : ''}`}
              onClick={() => setActiveTab('practice')}
            >
              <span className="kind">▣ Practice</span>
              <span className="lesson-name">REST API Practice Test</span>
              <small>10 Q</small>
            </button>
          </div>

          <div className="section-unit">
            <div className="unit-head">Section 3: MongoDB Integration</div>
            <button
              className={`lesson ${activeTab === 'overview' && selectedLesson === 'Connecting MongoDB with Mongoose' ? 'selected' : ''}`}
              onClick={() => loadVideoLesson('Connecting MongoDB with Mongoose')}
            >
              <span className="kind">▶ Video</span>
              <span className="lesson-name">Connecting MongoDB with Mongoose</span>
              <small>14:35</small>
            </button>
            <button className="lesson lab-item" onClick={onLaunchLab}>
              <span className="kind">⌘ LAB</span>
              <span className="lesson-name">
                <strong>Practical Incident Lab</strong>
                <br />
                <small>Debug a real MERN failure</small>
              </span>
              <span className="lab-badge">PCVL</span>
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
