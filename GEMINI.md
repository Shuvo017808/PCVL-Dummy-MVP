# Security Handover, Design & Resume Rules

## 1. Mandatory Host & Security Constraints
- Workspace boundary: Operate strictly inside `~/dev/agent-workspaces/PCVL-Dummy-MVP`. Never read or modify files in `/home`, `~/dev`, `~/.ssh`, browser profiles, or unrelated folders.
- Command Execution Protocol (MANDATORY before every terminal command):
  1. Show the exact command.
  2. Explain briefly what it does.
  3. Explain whether it modifies files, installs software, accesses the network, or changes system configuration.
  4. Wait for explicit user approval. Do NOT combine unrelated commands into large shell scripts.
- Forbidden actions:
  - NEVER use `sudo` or root privileges.
  - NEVER access Docker socket or LXD.
  - NEVER modify AppArmor, kernel settings, or global user namespace restrictions.
  - NEVER install global npm packages or new OS-level databases/daemons.
  - NEVER ask for or hardcode real/production credentials.

## 2. Application Security & UI Standards
- Use project-local SQLite so zero OS daemons or `sudo` installs are required.
- Create `.env.example` with placeholder values; keep real `.env` out of Git.
- Harden Express API with `helmet`, strict `cors` (`http://localhost:5173`), `bcryptjs` password hashing, JWT auth middleware, and `express-rate-limit` on `/api/auth` and `/api/payments/initiate`.
- Inspect user-submitted `.env` code in the lab strictly as plain text/regex—NEVER execute user input.
- Preserve 100% of the visual design, CSS variables, typography, and all 8 views from `index.html`.

## 3. Quota-Limit Checkpoint & Resume Protocol
- Always read `PROGRESS.md` first.
- Before writing code, inspect existing files and propose a minimal implementation plan for user approval.
- Immediately after completing each phase, mark `[x]` in `PROGRESS.md` and update `Next Action` so work resumes cleanly after any quota limit reset.
