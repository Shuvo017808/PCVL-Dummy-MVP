# Udemy Practical Competency Verification Layer (PCVL) — MVP Specification

## 1. Core Architecture & Scope
- **UI Baseline (`index.html`):** Preserve exact Udemy-clone layout, colors (`--purple: #5624d0`, `--ink: #1c1d1f`, `--bg: #f7f9fa`, `--green: #1e7a46`), and all 8 views (Home, Auth, Course Landing, Checkout, Course Player, Lab Setup, Dark 3-Column Workspace, Results), plus Mentor Review & Consent-Controlled Competency Report modal/views.
- **Target Pathway:** Junior MERN Full-Stack Developer (`Complete MERN Stack Development`, ৳ 1,499).
- **Database:** Project-local SQLite (`better-sqlite3` or `sqlite`) requiring zero OS daemon installation or `sudo`, structured around the 16-entity ERD concepts (Users, Roles/RBAC, Courses, Transactions, Enrollments, Pathways, Scenarios, AssessmentSessions, PracticeEnvironments, Submissions, SessionEvents, LogEvidence, VerificationRuns, VerificationChecks, MentorReviews, CompetencyReports, AuditRecords).

## 2. Authentication & RBAC (FR-01)
- Support roles: `LEARNER` (default on signup), `MENTOR` (seeded demo mentor account), and `ADMIN`.
- Hash passwords with `bcryptjs` and issue JWT tokens.

## 3. Dummy Payment + Phone OTP Flow (Checkout -> Course Unlock)
- On Checkout (`#checkout`), selecting Card / bKash / Nagad and clicking **Complete purchase** opens a realistic **Phone OTP Verification Modal**:
  1. Learner enters mobile number (e.g., `017XXXXXXXX`) -> calls `POST /api/payments/initiate`.
  2. Backend generates a random 6-digit OTP, stores a `PENDING` transaction with a 180-second expiry, and returns `{ transactionId, demoOtp }`.
  3. Frontend displays a realistic simulated SMS notification toast (`📱 Demo SMS to 017XXXXXXXX: Your payment OTP is XXXXXX`) so it can be tested immediately without a paid SMS gateway.
  4. Learner submits the 6-digit OTP -> calls `POST /api/payments/verify-otp`. Backend validates OTP & expiry, marks transaction `PAID`, creates an `Enrollment` record, and unlocks the Course Player.

## 4. Practical Incident Lab Workflow (Scenario `SCN-MERN-DB-01`)
- **Eligibility & Project Registration (FR-03, FR-04):** Enrolled learner submits a GitHub repo URL or ZIP filename (`POST /api/lab/sessions`). System creates a sanitised, read-only snapshot record (`checksum_before`) without touching any real repo (BR-02) and assigns allowlisted scenario `SCN-MERN-DB-01` (*MongoDB Connection Failure*).
- **Workspace & Fault State (FR-08 to FR-12):**
  - Displays dark 3-column IDE with countdown timer, server startup error logs (`MongoServerError: Authentication failed for database 'wrong_db'`), and `.env` editor (`MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=wrong_db`).
  - Records timestamped `SessionEvents`, allows selecting error logs as `LogEvidence`, and computes a structured unified code diff upon patch submission.
  - **Strict Safety Rule (NFR-04 / BR-05):** Inspect learner-submitted `.env` strictly as plain text/regex—NEVER run `eval()`, `exec()`, or shell commands on user input.
- **Deterministic Verification Suite (FR-13, FR-14):**
  - `POST /api/lab/sessions/:id/verify` validates whether `authSource=wrong_db` is fixed/removed in `MONGO_URI`.
  - Runs 4 deterministic checks (`Service health`, `API endpoints`, `Database read/write`, `Regression checks`), records `VerificationRun` + `VerificationChecks`, calculates recovery time, and locks an immutable `EvidencePack`.
- **Mentor Rubric Review & Consent-Controlled Competency Report (FR-15 to FR-18, BR-06 to BR-09):**
  - Keep `Course Completed` and `Mentor-Verified Practical Competency` as distinct states (BR-09).
  - Seeded Mentor account (or demo mentor switch) can inspect the Evidence Pack (timeline, selected logs, unified diff, test results), score the 4-level rubric (`1=Novice` to `4=Job-Ready`), and sign off (`PASS` / `NEEDS_REVISION`).
  - Once approved, generate a read-only Competency Report with a time-limited, revocable share token (`POST /api/reports/:id/share`, `DELETE /api/reports/:id/share`).
