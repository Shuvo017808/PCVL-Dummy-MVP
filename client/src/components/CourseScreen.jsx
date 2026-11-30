export default function CourseScreen({ course, enrollment, onBuyNow, onEnrollDemo, onGoPlayer }) {
  if (!course) return null;
  const discountPct = Math.round(((course.original_price_bdt - course.price_bdt) / course.original_price_bdt) * 100);

  return (
    <section id="course" className="screen active">
      <div className="course-hero">
        <div className="course-hero-grid">
          <div>
            <div className="crumb">
              Development › Web Development › <span>Full-Stack Development</span>
            </div>
            <h1>{course.title}: Build Real-World Applications</h1>
            <p>
              Learn MongoDB, Express, React and Node.js by building complete full-stack applications and practicing real
              development workflows.
            </p>
            <div className="meta">
              <span style={{ color: '#f3ca8c', fontWeight: 800 }}>{course.rating} ★★★★★</span>
              <a href="#reviews">({course.review_count.toLocaleString()} ratings)</a>
              <span>12,450 students</span>
            </div>
            <div className="meta">
              <span>Created by <a href="#instructor">{course.instructor_name}</a></span>
            </div>
            <div className="meta">
              <span>✓ Last updated 11/2026</span>
              <span>✓ English</span>
            </div>
          </div>

          <div className="course-purchase">
            <div className="purchase-art">{course.thumb_label}</div>
            <div className="purchase-body">
              <div className="big-price">
                ৳ {course.price_bdt.toLocaleString()}{' '}
                <small style={{ fontSize: 14, textDecoration: 'line-through' }}>
                  ৳ {course.original_price_bdt.toLocaleString()}
                </small>
              </div>
              <p style={{ color: '#b32d0f', fontWeight: 700, fontSize: 12 }}>
                {discountPct}% off · Limited time offer
              </p>

              {enrollment ? (
                <button className="btn primary wide" onClick={onGoPlayer}>
                  Go to course ({enrollment.enrollment_type})
                </button>
              ) : (
                <>
                  <button className="btn primary wide" onClick={onBuyNow}>
                    Buy now
                  </button>
                  <button className="btn wide" style={{ marginTop: 8 }} onClick={onEnrollDemo}>
                    Enroll in course demo
                  </button>
                </>
              )}

              <p style={{ textAlign: 'center', fontSize: 11, color: '#6a6f73' }}>
                30-Day Money-Back Guarantee
              </p>
              <ul>
                <li>✓ 42 hours on-demand video</li>
                <li>✓ 18 coding exercises</li>
                <li>✓ 6 quizzes &amp; assignments</li>
                <li>✓ Practical incident lab</li>
                <li>✓ Lifetime access</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <div className="course-detail-layout">
        <div>
          <div className="learn-box">
            <h2>What you'll learn</h2>
            <div className="learn-grid">
              <div>Build full-stack applications using MERN</div>
              <div>Design REST APIs with Express</div>
              <div>Connect MongoDB and manage data</div>
              <div>Build responsive React interfaces</div>
              <div>Debug common backend failures</div>
              <div>Test and deploy web applications</div>
            </div>
          </div>
          <div className="detail-block">
            <h2>Course content</h2>
            <p>12 sections · 86 lectures · 42h 15m total length</p>
            <div className="curriculum-summary">
              <div className="row"><strong>Getting Started with MERN</strong><span>8 lectures · 2h 10m</span></div>
              <div className="row"><strong>Building REST APIs with Node &amp; Express</strong><span>12 lectures · 5h 20m</span></div>
              <div className="row"><strong>MongoDB &amp; Mongoose</strong><span>10 lectures · 4h 40m</span></div>
              <div className="row"><strong>React Frontend Development</strong><span>14 lectures · 7h 10m</span></div>
              <div className="row"><strong>Full-Stack Integration &amp; Deployment</strong><span>9 lectures · 5h 30m</span></div>
            </div>
          </div>
          <div className="detail-block" id="instructor">
            <h2>Instructor</h2>
            <p>
              <strong>{course.instructor_name}</strong>
              <br />
              Full-stack engineer and instructor. Focused on practical web development and production workflows.
            </p>
          </div>
          <div className="detail-block" id="reviews">
            <h2>Student feedback</h2>
            <p>
              <span className="rating">{course.rating} ★★★★★</span> · Course rating based on{' '}
              {course.review_count.toLocaleString()} reviews
            </p>
          </div>
        </div>
        <div className="sticky-spacer" />
      </div>
    </section>
  );
}
