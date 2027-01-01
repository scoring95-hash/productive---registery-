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
- **Personal Assistant** — plan my day, catch me up, review my mistakes,
  quiz me, rebalance missed work, explain a topic. Proposed changes always
  wait for your confirmation, with dismiss and undo.
- **Spaced review** — error-log entries and recall cards return after
  1, 3, 7, then 14 days until mastered.
- **Weekly review** — planned vs completed time, subject balance,
  recurring mistake patterns, and one recommended adjustment.
- **Templates** — JEE student, school student, professional, and more.
  Applying a template over existing data asks first.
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

Production:

```bash
npm run build
NODE_ENV=production npm start
```

## Personal Assistant & AI engines

The assistant works with zero setup through the offline **Local Coach**.
For richer reasoning you can connect Gemini in either of two ways:

1. **Server key** — set `GEMINI_API_KEY` in the server environment
   (see `.env.example`). The key stays on the server; the browser only
   calls `/api/ai/*`.
2. **Your own key (BYOK)** — paste your Google AI Studio key in
   **Assistant → Engines**. It is stored encrypted in your browser vault
   and used to call Google directly.

Other engines: on-device WebGPU models and a self-hosted local server
(OpenJarvis/Ollama/LiteRT-LM). You can choose which context is included,
and every change the assistant proposes needs your confirmation before it
is applied.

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
server.ts                  Express API (Gemini proxy, YouTube, MCP routes)
tests/                     Unit tests for the pure utility modules
```

State is a single versioned `StudyOSState` object persisted locally
(encrypted when a passcode is set). New fields are optional and old data
is normalized on load, so existing workspaces and older backups keep
working.

## Privacy & backups

- Data is local-first; export a backup from **Customize → Backup & Local
  Data**, or a password-protected copy from **Customize → Privacy**.
- Restoring validates the file first and asks for confirmation with a
  summary of what will be replaced.
- Backups from a newer app format are rejected with a clear message
  instead of being half-applied.

## Contributing

Keep changes calm and coherent: one clear primary action per screen,
progressive disclosure for detail, confirmation before destructive or
AI-proposed changes, and tests for pure logic. Run `npm run lint`,
`npm test`, and `npm run build` before opening a pull request.
