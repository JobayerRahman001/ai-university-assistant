# AI University Assistant

An independent, multi-university academic productivity platform where students manage their academic life and interact with an AI assistant that genuinely reads their course materials. Built with React + TypeScript, Node/Express, PostgreSQL (with pgvector) and a real Retrieval-Augmented Generation pipeline.

> **Independent platform notice:** AI University Assistant is an independent academic productivity tool and is **not** an official university system. “Independent University, Bangladesh (IUB) — supported university” refers to platform support only; no official IUB integration, records, policies or authorization are claimed. Universities can be added by admins; students can also add their own during onboarding.

## What's new (v2)

- **Multi-university architecture** — `universities` + `programs` tables, university scoping across users/departments/courses/sessions. IUB ships as the first supported university; students can add “Other” universities (community status) at onboarding.
- **5-step onboarding wizard** — Account → University → Academic info (student ID, program, batch, semester) → Profile preferences (avatar, phone, timezone, study hours) → Complete. Skippable, editable later in Settings.
- **Email verification** — hashed single-use tokens (24 h expiry), resend with the dev **console provider** (link logged + returned in the API for local testing) or the **Resend** production provider via `EMAIL_*` env vars. Delivery is never faked.
- **My Academics (self-service)** — students create **personal courses** (auto-enrolled) and manage their own assignments, exams, attendance and grades without any administrator. Clearly separated from demo/institutional data.
- **CSV import** — grades/courses import with parse → preview → validate (per-row errors, duplicate detection) → confirm; server re-validates everything; no silent overwrites.
- **“My Academics” AI mode** — answers “What is my CGPA?” strictly from the student's own database rows (deterministic snapshot, works offline; LLM only phrases the answer when configured — it can never invent academic facts).
- **Admin AI diagnostics** — real provider connection test (1-token ping + test embedding, latency reported), honest “not configured” state, key never exposed.
- **Full settings & privacy** — profile/academic fields, avatar upload, verification status + resend, password change, privacy explanation, and account deletion (password-confirmed, cascades all personal data).
- **Empty dashboard setup panel** — new students get guided actions (add course, import CSV, upload material, ask AI) instead of a blank screen.

## Overview

| Role | What they can do |
|---|---|
| **Student** | Onboarding, dashboard setup panel, personal courses + full academic CRUD, CSV import, assignments/exams/attendance/grades, CGPA + what-if, document upload, RAG chat with citations, My-Academics AI mode, quizzes, flashcards, study plans, notifications, search, settings/privacy/account deletion |
| **Instructor** | Create/manage courses, materials knowledge base, assignments & exams, attendance recording, grading, announcements, rosters & course analytics |
| **Admin** | Users/roles, courses, departments, sessions, universities & programs, announcements, system analytics, **AI diagnostics**, audit log |

Authorization is enforced on the backend for every endpoint — cross-user and cross-university isolation is covered by dedicated tests (IDOR attempts return 403/404).

## Tech stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Recharts, lucide-react, react-markdown
- **Backend:** Node.js 18+, TypeScript, Express 4, Zod (validation), JWT auth, bcryptjs, multer, express-rate-limit, helmet
- **Database:** PostgreSQL-compatible SQL with pgvector for embeddings
  - **Zero-setup dev mode (default):** embedded PostgreSQL ([PGlite](https://github.com/electric-sql/pglite), Postgres compiled to WASM) including the pgvector extension — no server install needed
  - **Production mode:** real PostgreSQL via `DATABASE_URL`
- **Documents:** pdf-parse (PDF), mammoth (DOCX), JSZip (PPTX text runs), plain text
- **AI:** provider-agnostic layer — any OpenAI-compatible API (OpenAI, OpenRouter, Azure gateways, Ollama, LM Studio, vLLM…). Fully functional offline fallback when no key is configured.

## Architecture

```
client/                     React SPA
  src/api/                  typed API client + SSE streaming helper
  src/components/           UI kit, charts, layout, document uploader
  src/context/              Auth + Toast providers
  src/pages/                one folder per feature (auth, dashboard, courses, assistant, …)

server/                     Express REST API
  src/db/                   adapter over PGlite / node-postgres, SQL migrations, vector helpers
  src/middleware/           auth (JWT), RBAC, validation, rate limiting, error handler
  src/routes/               one router per resource
  src/services/
    documents/              text extraction + chunking
    ai/                     provider, embeddings, retrieval, prompts, chat, quiz/flashcard generation, study planner
    cgpa.service.ts         deterministic CGPA engine (unit-tested)
    attendance.service.ts   attendance math (unit-tested)
  tests/                    unit + full API integration tests (in-memory PGlite)
```

### RAG pipeline

```
Upload → validate → extract text (PDF/DOCX/PPTX/TXT) → clean → chunk (~900 chars, sentence-aware)
      → embed → store vectors (pgvector) → status READY
Question → embed query → vector search (scoped by enrollment/teaching/admin)
        → top-k chunks → context construction → LLM (or extractive mode) → grounded answer + sources
```

Processing status is real: documents move through `processing → ready | failed`, the UI polls and shows each state, and citations link answers back to the exact documents.

### AI provider configuration

The LLM and embedding provider are changed entirely through environment variables (`AI_API_KEY`, `AI_BASE_URL`, `AI_CHAT_MODEL`, `AI_EMBEDDING_MODEL`). No keys are hardcoded.

**Offline mode (no `AI_API_KEY`):** the app is not a dead end. Retrieval runs on a deterministic local embedding model (`local-hash-v1`, 384-dim), chat answers are assembled directly from the retrieved course passages, and quizzes/flashcards are generated extractively from the material. Every offline answer is clearly labeled in the UI (`Offline mode — retrieval only`). Study plans are always generated by deterministic code — the CGPA and attendance math is never delegated to an LLM.

## Quick start (development)

Prereqs: Node.js 18+ (built and tested on Node 22).

```bash
# 1. install
npm --prefix server install
npm --prefix client install

# 2. configure (optional — defaults work with the embedded database)
cp .env.example .env

# 3. create schema + seed demo data (real ingestion pipeline)
npm run seed

# 4. run (two terminals)
npm run dev:server     # API on http://localhost:4000
npm run dev:client     # SPA on http://localhost:5173 (proxies /api)
```

### Demo credentials (created by the seed)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@university.edu` | `Admin@123` |
| Instructor | `j.smith@university.edu` | `Instructor@123` |
| Instructor | `m.chen@university.edu` | `Instructor@123` |
| Student | `alex@university.edu` | `Student@123` |
| Student | `maya@university.edu` / `omar@…` / `sara@…` | `Student@123` |

The seed creates departments, two academic sessions (Spring 2026 graded history + current Fall 2026), five courses with syllabi and schedules, enrollments, real grades, assignments (upcoming + overdue + submitted), exams, six weeks of attendance, announcements and three lecture-note documents that are processed through the **real** extraction/embedding pipeline so RAG works immediately. Re-seed from scratch with `npm run seed -- --reset`.

## Environment configuration

Copy `.env.example` to `.env`. Key variables:

```ini
PORT=4000
JWT_SECRET=dev-only-secret-change-me     # REQUIRED to change in production
DATABASE_URL=                            # empty = embedded PGlite at DATA_DIR
DATA_DIR=./data                          # database + uploaded files live here
AI_API_KEY=                              # empty = offline extractive mode
AI_BASE_URL=https://api.openai.com/v1
AI_CHAT_MODEL=gpt-4o-mini
AI_EMBEDDING_MODEL=text-embedding-3-small
ATTENDANCE_THRESHOLD=75
MAX_UPLOAD_MB=25
CLIENT_ORIGIN=http://localhost:5173
```

### Using a real PostgreSQL server

1. Install PostgreSQL 14+ **with the pgvector extension**.
2. Create a database, set `DATABASE_URL=postgres://user:pass@host:5432/db`.
3. `npm run migrate` applies the SQL migrations (tracked in `_migrations`).

The same SQL migrations run on both backends; the driver is selected purely by `DATABASE_URL`.

> **Embedding model note:** vectors are keyed to the embedding model that created them. If you change `AI_EMBEDDING_MODEL`/`AI_API_KEY` after ingesting documents, re-upload or reprocess (`POST /api/documents/:id/reprocess`) existing documents.

## Testing

```bash
npm test          # 128 tests: unit + full API integration
```

- **Unit:** CGPA engine, what-if projections, attendance percentages, grade scale, text cleaning/chunking, local embeddings (determinism, similarity properties), study-plan generator (UTC-safe date math).
- **API integration:** auth (register/login/password), email verification (send/verify/reuse/invalid/expired/idempotent), onboarding (IUB selection, programs, other-university flow, mismatched program rejection), profile (fields, free-text program creation, avatar upload + type rejection), personal courses (create/auto-enroll/hidden-from-others), assignments + submissions + grading with notifications, exams, attendance recording with threshold warnings, grades + deterministic what-if, the full document pipeline (upload → processing → ready → retrieval), RAG chat (course scoping + isolation), **cross-user isolation suite** (Student B vs A: courses, assignments, attendance, grades, documents, conversations, RAG retrieval, My-Academics leak checks), **CSV import** (valid/invalid/duplicate skip/update/ownership/template), **AI diagnostics** (admin-only, honest unconfigured state, no key material in responses), **My-Academics mode** (real CGPA answers), quizzes, flashcards, study plans, conversations, announcements, notifications, global search, dashboards, analytics, audit logging, account deletion.

## How a student uses the platform

1. Visit the landing page → **Create Account** (email + password; a verification link is sent — in dev it's printed by the server console and returned by the API).
2. **Onboarding wizard:** select your university (IUB pre-configured, or add another), pick a program (community-suggested — verify with your university), enter student ID/batch/semester, optionally avatar/phone/timezone/study hours.
3. Verify your email via the link (dev mode opens the link directly).
4. From the dashboard setup panel: **Add your first course** (or **Import CSV**).
5. Add assignments/exams, record attendance, set grades — or import them.
6. **Upload study materials** (PDF/DOCX/PPTX/TXT) — they're extracted, chunked and embedded.
7. **Ask the AI Assistant** — Course mode answers from your materials with citations; **My Academics** mode answers from your own records.
8. Generate quizzes, flashcards and study plans from your materials.
9. Track everything from the dashboard; manage privacy/account in **Settings**.

## API overview

All routes are under `/api`, authenticated with `Authorization: Bearer <jwt>`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` (self-service student), `POST /auth/login`, `POST /auth/logout`, `GET/PATCH /auth/me`, `PATCH /auth/password` |
| Users (admin) | `GET/POST /users`, `PATCH /users/:id` (role, active, password, department) |
| Departments / Sessions | `GET/POST/PATCH/DELETE /departments`, `GET/POST/PATCH/DELETE /academic-sessions` (one current) |
| Courses | `GET /courses` (role-scoped: enrolled/teaching/all), `POST /courses`, `GET/PATCH/DELETE /courses/:id`, `POST/DELETE /courses/:id/enroll`, `GET /courses/:id/students` |
| Assignments | `GET /assignments` (with my submission state), `POST/PATCH/DELETE`, `POST /assignments/:id/submit` (progress + submission), `GET /assignments/:id/submissions`, `PATCH /assignments/submissions/:id/grade` |
| Exams | `GET /exams?scope=upcoming\|past`, `POST/PATCH/DELETE` |
| Attendance | `GET /attendance/me`, `GET /attendance/course/:id`, `POST /attendance` (bulk upsert per session date, threshold warnings) |
| Grades | `GET /grades/me`, `POST /grades` (instructor posts letter), `POST /grades/what-if` (deterministic projection) |
| Documents | `POST /documents` (multipart), `GET /documents` (scoped + status filter), `GET /documents/:id`, `GET /documents/:id/download`, `DELETE`, `POST /documents/:id/reprocess` |
| AI | `GET /ai/status`, `GET /ai/conversations`, `GET/PATCH/DELETE /ai/conversations/:id`, `POST /ai/chat`, `POST /ai/chat/stream` (SSE), `POST /ai/quizzes` + `GET /ai/quizzes/:id` + `POST /ai/quizzes/:id/attempts`, `POST /ai/flashcards/generate` + `GET/PATCH/DELETE /ai/flashcards`, `POST/GET /ai/study-plans` + task updates + `POST /ai/study-plans/:id/regenerate` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id` |
| Announcements | `GET /announcements` (scoped), `POST`, `DELETE` |
| Search | `GET /search?q=` (courses, assignments, exams, documents, announcements) |
| Dashboards / Analytics | `GET /dashboard` (role-shaped payload), `GET /analytics/student\|instructor\|admin` |
| Health | `GET /api/health` |

Errors return `{ "error": { "code", "message" } }` with meaningful status codes; validation failures return 422 with the offending field, and internal errors never leak stack traces (details are logged server-side only).

## Security notes

- Passwords hashed with bcrypt (cost 10); JWT bearer tokens with configurable expiry.
- Role checks are applied server-side on every route; ownership checks per resource (course instructor vs admin vs student enrollment).
- Zod validation on bodies, queries and params; parameterized SQL everywhere (no string-built queries with user input).
- Upload validation: extension + MIME allow-list (PDF/DOCX/PPTX/TXT), size limit, randomized stored filenames, files served only through an authenticated download endpoint (no public static file access).
- Rate limiting on auth and AI endpoints; helmet security headers; CORS restricted to `CLIENT_ORIGIN`.
- Sensitive operations (logins, role changes, user/course/document management) are written to `audit_logs`.
- Safe error messages: provider/DB failures are surfaced as friendly text; conversations are preserved when the AI service fails (HTTP 503 with a clear message).

## Production deployment

1. Provision PostgreSQL 14+ with pgvector; set `DATABASE_URL` and a strong `JWT_SECRET`.
2. `npm run build` — compiles the server (`server/dist`) and bundles the client (`client/dist`).
3. Start the API: `node server/dist/index.js` (set `NODE_ENV=production`; serve `client/dist` behind any static host/CDN and proxy `/api` to the server, or point the client build at the API origin).
4. Run `npm run migrate` (and optionally seed a starting admin via `npm run seed` — change the demo passwords or delete them afterwards).
5. Persist `DATA_DIR` (uploaded documents + embedded DB if used) on a durable volume.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Embedded PostgreSQL ready` never appears | Another process holds `DATA_DIR`; set a fresh `DATA_DIR` |
| Chat says "AI service is temporarily unavailable" | Provider configured (`AI_API_KEY`) but the call failed — check `AI_BASE_URL`, key, model name; the conversation is preserved |
| Everything says "Offline mode — retrieval only" | No `AI_API_KEY` set — intended behavior; set the key and restart |
| Retrieval finds nothing after changing embedding model | Documents were embedded with the old model — reprocess documents |
| 403 on instructor actions | The instructor doesn't own the course — only the course's instructor or an admin may manage it |
| Port already in use | Change `PORT` (API) or the Vite port; `CLIENT_ORIGIN` must match the SPA origin |

## Known limitations

- The local offline embedding model is good for exact-topic retrieval but weaker at paraphrases than a hosted embedding model.
- Assignment submissions are text/notes-based (no multi-file attachment storage).
- Attendance marking is manual per session (no calendar auto-scheduling).
- The production bundle ships as a single JS chunk (~1 MB, mostly Recharts) — fine for an internal tool, could be code-split if needed.
