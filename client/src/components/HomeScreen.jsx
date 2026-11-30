export default function HomeScreen({ courses, searchQuery, onSelectCourse, onNavigate }) {
  const q = searchQuery.trim().toLowerCase();
  const visibleCourses = q
    ? courses.filter((c) => `${c.title} ${c.subtitle} ${c.instructor_name}`.toLowerCase().includes(q))
    : courses;

  return (
    <section id="home" className="screen active">
      <div className="hero">
        <div className="hero-copy">
          <div className="eyebrow">Learn without limits</div>
          <h1>Skills that move you forward.</h1>
          <p>
            Build in-demand skills with courses from expert instructors. Learn at your own pace and put your knowledge
            into practice.
          </p>
          <div className="hero-actions">
            <button
              className="btn primary"
              onClick={() => document.getElementById('popular')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Explore courses
            </button>
            <button className="btn" onClick={() => onNavigate('auth', { mode: 'signup' })}>
              Start learning
            </button>
          </div>
        </div>
        <div className="hero-art">
          <div className="laptop">
            <div className="laptop-screen">
              <div style={{ color: '#c4a7ff' }}>&lt; MERN /&gt;</div>
              <div>const app = express();</div>
              <div className="code-purple">app.use(express.json());</div>
              <div className="code-green">mongoose.connect(DB_URL);</div>
              <br />
              <div style={{ color: '#7f8498' }}>// Build something great.</div>
              <div className="code-purple">app.listen(PORT);</div>
            </div>
          </div>
          <div className="laptop-base" />
        </div>
      </div>

      <div className="trustbar">
        <div><strong>25K+</strong><span>Students learning</span></div>
        <div><strong>Expert-led</strong><span>Technical courses</span></div>
        <div><strong>Learn anywhere</strong><span>Lifetime access</span></div>
        <div><strong>Hands-on</strong><span>Practice as you learn</span></div>
      </div>

      <div className="section" id="popular">
        <h2>What to learn next</h2>
        <p className="section-sub">Explore courses to help you build practical skills.</p>
        <div className="course-grid">
          {visibleCourses.map((c) => (
            <article key={c.id} className="course-card" onClick={() => onSelectCourse(c)}>
              <div className={`course-thumb ${c.thumb_class}`}>
                <b>{c.thumb_label}</b>
              </div>
              <div className="course-info">
                <h3>{c.title}</h3>
                <p>{c.subtitle}</p>
                <p>{c.instructor_name}</p>
                <p className="rating">
                  {c.rating} ★★★★★{' '}
                  {c.review_count > 1500 && (
                    <span style={{ color: '#6a6f73', fontWeight: 400 }}>
                      ({c.review_count.toLocaleString()})
                    </span>
                  )}
                </p>
                <div className="price">৳ {c.price_bdt.toLocaleString()}</div>
                {c.badge && <span className="tag">{c.badge}</span>}
              </div>
            </article>
          ))}
        </div>
      </div>

      <div className="banner-strip">
        <div className="banner-inner">
          <div>
            <h3>Learn it. Build it. Prove it.</h3>
            <p>Take your course skills into realistic practical challenges.</p>
          </div>
          <button
            className="btn primary"
            onClick={() => {
              const mern = courses.find((c) => c.slug === 'complete-mern-stack-development') || courses[0];
              if (mern) onSelectCourse(mern);
            }}
          >
            Explore MERN course
          </button>
        </div>
      </div>

      <div className="footer">
        <div className="brand">udemy<span style={{ color: '#a78bfa' }}>.</span></div>
        <p><small>Learning that gets you there.</small></p>
      </div>
    </section>
  );
}
