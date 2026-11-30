# PCVL-Dummy-MVP Progress Tracker

**Current Status:** COMPLETED
**Last Completed Phase:** Phase 6 — Turso Cloud SQLite, Vercel Serverless Config & SSLCommerz Sandbox Payment Hook
**Next Action:** Ready for local testing (`npm --prefix server start` and `npm --prefix client run dev`) or cloud deployment (Vercel + Turso).

## Phases
- [x] **Phase 0: Workspace Inspection & Minimal Plan**
  - Inspect existing files, identify dependencies and security-sensitive components, and wait for user approval on the minimal plan.
- [x] **Phase 1: Project Scaffold & Environment Setup**
  - Initialize `server/` and `client/` with project-local `package.json`, `.env.example`, and local `.env` (SQLite).
- [x] **Phase 2: Database Schema & Seed Data**
  - Create relational tables matching `PCVL_SPEC.md` (Users, Roles, Courses, Transactions, Enrollments, Scenarios, AssessmentSessions, SessionEvents, LogEvidence, Submissions, VerificationRuns, VerificationChecks, MentorReviews, CompetencyReports, AuditRecords) and `server/seed.js` (4 courses, scenario `SCN-MERN-DB-01`, and demo mentor `mentor@pcvl.demo`).
- [x] **Phase 3: Hardened Backend API**
  - Implement JWT Auth + RBAC (`LEARNER`, `MENTOR`, `ADMIN`) with `helmet`, strict `cors`, `bcryptjs`, and rate limiting.
  - Implement Dummy Phone OTP Payment (`/api/payments/initiate` -> 6-digit OTP + 180s expiry; `/api/payments/verify-otp` -> `PAID` + `Enrollment`).
  - Implement Safe Incident Lab (`/api/lab/sessions`, `/api/lab/sessions/:id/logs`, `/api/lab/sessions/:id/verify` using plain-text diff & 4 deterministic checks), Mentor Rubric Review (`/api/mentor/sessions/:id/review`), and Revocable Competency Report sharing (`/api/reports/:id/share`).
- [x] **Phase 4: Frontend React Port (Exact `index.html` UI + PCVL Flows)**
  - Port all 8 views and exact CSS from `index.html` into `client/`.
  - Connect Auth, Checkout + Phone OTP Modal (with simulated SMS toast), Course Player (Quiz, Assignment, Practice), Incident Lab Workspace (log evidence selection, `.env` fix, unified diff), Results, Mentor Review drawer/view, and Shareable Competency Report.
- [x] **Phase 5: Automated Integration & Security Tests**
  - Write and run `server/tests/e2e.test.js` (`node --test`) verifying Auth/RBAC, unauthorized access blocking, Phone OTP expiry & verification, Enrollment, Lab `.env` fix verification, Mentor sign-off, and Report share token revocation.
- [x] **Phase 6: Turso Cloud SQLite, Vercel Serverless Config & SSLCommerz Sandbox Payment Hook**
  - Unified async database abstraction (`@libsql/client` for Turso Cloud when `TURSO_DATABASE_URL` is set, local SQLite fallback when unset).
  - Auto-run `initSchema` and `seedDatabase` on cold-start if `users` table is empty (`ensureDatabaseReady`).
  - Vercel Serverless Function entry (`api/index.js`) and root routing (`vercel.json`).
  - Relative `/api` default in production for same-origin Vercel deployment (`client/src/api/client.js`).
  - Env-toggleable SSLCommerz Sandbox endpoints (`/api/payments/sslcommerz/init`, `/success`, `/fail`, `/cancel`) with automatic fallback to Dummy Phone OTP when `SSLCOMMERZ_STORE_ID` is empty.
  - Updated `CheckoutScreen.jsx` to check SSLCommerz first and `App.jsx` to handle payment return redirects.
  - Verified with 100% passing tests (`npm --prefix server test`: 3/3 passed) and successful client production build (`npm --prefix client run build`).
