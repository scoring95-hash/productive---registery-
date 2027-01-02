# Productive Registry

A calm, local-first daily operating system for students and independent
workers — with a built-in **Personal Assistant** for planning your day,
reviewing mistakes, and reflecting on your week.

Your data lives in your browser by default. Nothing is uploaded unless you
choose a cloud AI engine or export a backup yourself.

## Highlights

- **Today, without the noise** — one clear next step (overdue work, due
  spaced reviews, upcoming tests, priority topics), with everything else
  progressively disclosed.
- **Personal Assistant** — one built-in assistant woven through every
  screen with plain actions (Plan my day, Help me start, Review mistakes,
  Quiz me). Proposed changes preview first; you confirm, skip, or undo.
- **Spaced review** — error-log entries and recall cards return after
  1, 3, 7, then 14 days until mastered.
- **Weekly review** — planned vs completed time, subject balance,
  recurring mistake patterns, and one recommended adjustment.
- **Templates** — JEE student, school student, professional, and more.
  Applying a template over existing data asks first.
- **Exam countdown revision** — editable JEE Main / CBSE board countdowns
  with daily revision targets and error-log review. Targets count only
  real logged work; there is no one-click completion.
- **Data safety** — JSON export/import with restore validation and
  confirmation, password-protected encrypted backups, monthly archive
  files, and a gentle reminder when your last backup gets old.
- **Private by design** — optional passcode lock with an encrypted vault,
  discreet mode, strict-offline shield, and on-device AI options.

## Quick start

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

The dev server is Express (`server.ts`) with Vite middleware, so the API
routes and the app share one port. Set `PORT` to use a different port.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app + API server in development mode |
| `npm run build` | Production build into `dist/` |
| `npm start` | Run the server (serves `dist/` when `NODE_ENV=production`) |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Unit tests (Node test runner via `tsx`) |
| `npm run budget` | Check production chunk-size budgets (after `npm run build`) |

Production:

```bash
npm run build
NODE_ENV=production npm start
```

## Personal Assistant & AI engines

**Server AI is the default** when the deployment has a server key
configured, so normal users need no setup. Optional on-device AI and the
offline **Local Coach** remain available, and Private Mode / Strict
Offline Shield still block cloud calls. Gemini can be connected in either
of two ways:

1. **Server key** — set `GEMINI_API_KEY` in the server environment
   (see `.env.example`). The key stays on the server; the browser only
   calls `/api/ai/*`.
2. **Your own key (BYOK)** — paste your Google AI Studio key in
   **Assistant → Setup**. Session-only is the default: the key stays in
   current page memory only and is lost on reload. Persistent storage is
   available only inside the encrypted workspace passcode vault; without the
   lock, the key is never written to browser storage. The key is used to
   call Google directly and is never included in backups.

Other built-in engines: on-device WebGPU models and a self-hosted local
server (OpenJarvis/Ollama/LiteRT-LM) live under **Assistant → Setup /
Advanced**, with reply style and context controls. Everyday screens stay
simple: one contextual Assistant bar per page at most. Every change the
built-in assistant proposes needs your confirmation before it is applied.

### Linked AI (MCP) — Phase 1 manual approval

Linked/external AI is separate from the built-in Personal Assistant and
lives only in **Customize → Privacy → Linked AI (MCP)**. It is **Private by
default**: linked AI gets nothing, and entering Private (or global Private /
Strict Offline) cancels pending proposals. In Read-only or Ask Before
Writing mode you explicitly copy/download a scoped summary (notes and recall
answers are never included). In Ask mode, the linked AI can return a JSON
action packet; you paste it back, preview/edit it in the approval queue, and
approve or reject it. **Nothing auto-applies**, there is no live remote read
or write, and the MCP endpoint's packet tools are stateless validators only.
Disconnect-all and reset are available in the same panel.

The panel opens with a **“Connect Raphael privately”** checklist that walks
the owner through this same Phase 1 flow in order — leave Private only
deliberately, choose Read-only or Ask Before Writing, grant scopes, copy the
instructions and scoped summary to Raphael, then approve any returned packet.
It is setup guidance only: it does not create a live/public connection, grant
Raphael independent access, or add an unauthenticated endpoint. The owner
remains in control, Private/Strict Offline overrides linked AI, and pause or
disconnect is always available. An authenticated live connection is a future
Phase 2 design, not an enabled feature.

> **Public deployment warning:** do not expose an unrestricted owner-funded
> Gemini key to the internet. AI endpoints are rate-limited and same-origin
> checked, but that is not authentication — prefer user BYOK or platform/auth
> protection. See [SECURITY.md](SECURITY.md) for the full checklist.
>
> Never commit an API key. `.env` is git-ignored; `.env.example` contains
> placeholders only. There is no shared or bundled key.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | No | Server-side Gemini key for the Personal Assistant |
| `PORT` | No | Server port (default `3000`) |
| `NODE_ENV` | No | `production` serves the built `dist/` bundle |
| `APP_URL` | No | Public URL of the deployment, if any |
| `GEMINI_MODEL` | No | Strict `gemini-*` model override; invalid values fall back |
| `PUBLIC_BASE_URL` | No | Canonical origin for MCP discovery URLs |
| `HOST` / `TRUST_PROXY` | No | Bind host; set `TRUST_PROXY=1` only behind a trusted proxy (e.g. Cloud Run) |
| `ALLOWED_ORIGINS` / `MCP_ALLOWED_ORIGINS` | No | Exact extra browser origins; no wildcard CORS |
| `AI_*` budget variables | No | Per-IP/global/daily AI abuse budgets — see `.env.example` |
| `MCP_ENABLE_SNAPSHOT_ANALYSIS` | No | Legacy snapshot tool; leave unset (off) — Phase 1 uses scoped summaries |

## Architecture

```
src/
  App.tsx                  Shell, lazy-loaded tabs/modals, backup reminder
  components/              Views (Overview, Today, Roadmap, Tests, Recall,
                           Assistant, Customize) and shared UI
    ai/                    Assistant chat, YouTube studio, notes, engines
  context/StudyContext.tsx Single source of truth + all state actions
  data/                    Defaults, workspace templates (blueprints), themes
  types/study.ts           Shared state types
  utils/
    storage.ts             Persistence, normalization/migration, dates
    nextAction.ts          Deterministic next-best-action ranking
    reviewSchedule.ts      Spaced-review ladder (1/3/7/14 days)
    weeklyReview.ts        Weekly review aggregation
    backup.ts              Backup validation + reminder status
    privacyCrypto.ts       Passcode vault, encrypted backups, sanitization
    geminiHelium.ts        Personal Assistant (Gemini) client — internal name
    heliumBrain.ts         Assistant command brain — internal name
    localCoach.ts          Offline assistant
    agentAccess.ts         Linked AI scopes, summaries, packet queue/audit
server.ts                  Express API (Gemini proxy, YouTube, MCP routes)
server/agentPacket.mjs     Stateless MCP packet contract/validation
tests/                     Unit tests for the pure utility modules
```

State is a single versioned `StudyOSState` object persisted locally
(encrypted when a passcode is set). New fields are optional and old data
is normalized on load, so existing workspaces and older backups keep
working.

## Privacy & backups

- New installs start in **Balanced** mode (Server AI by default, Strict
  Offline Shield off) so the assistant works with no setup; existing
  installs keep their stored choice. **Private** is Local Coach +
  Strict Offline Shield. **Balanced** allows minimized cloud context;
  **Connected** also
  allows mistake summaries and saved-video titles. Raw notes remain off
  unless explicitly enabled, and Assistant → Advanced previews the exact
  context sent with the next message.
- Assistant chats have a retention choice (7/30/90 days or until deleted);
  the redacted AI-action audit is capped and kept up to 90 days. Both can be
  cleared in Privacy.
- Linked-AI settings/proposals/audit are stored separately (vault-encrypted
  with the workspace lock), shown in the local-data inventory, selectively
  clearable, and never included in workspace backups.
- Data is local-first; a password-protected backup from **Customize →
  Privacy** is recommended. Plain JSON export warns first because anyone
  with the file can read it.
- Restoring validates the file first and asks for confirmation with a
  summary of what will be replaced.
- Backups from a newer app format are rejected with a clear message
  instead of being half-applied.

## Contributing

Keep changes calm and coherent: one clear primary action per screen,
progressive disclosure for detail, confirmation before destructive or
AI-proposed changes, and tests for pure logic. Run `npm run lint`,
`npm test`, and `npm run build` before opening a pull request.
