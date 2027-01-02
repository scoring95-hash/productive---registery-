# Security — Productive Registry

Productive Registry is **local-first**: your workspace lives in your browser.
This document explains what stays local, what can leave the device, how API
keys are handled, and how to deploy the optional server safely.

## Threat model

- **Protected:** workspace data at rest in the browser (optional encrypted
  vault), backups in transit/storage (optional encrypted backup), the user's
  own Gemini API key, and the server operator's Gemini quota.
- **Not protected against:** a compromised device/browser profile, malicious
  browser extensions, XSS from a future bug (mitigated by CSP and input
  validation), or offline brute force against a copied vault/backup with a
  weak passcode. Client-side cooldown slows casual guessing only — passcode
  length and the PBKDF2 work factor are the real defense.
- **Trust boundaries:** browser ↔ optional Express server ↔ Google Gemini;
  browser ↔ Hugging Face / jsDelivr (optional on-device AI); browser ↔ local
  LAN AI server (only when the user configures one); MCP client ↔ MCP server.

## What stays local

- Workspace state, logs, notes, chats, and settings are stored in browser
  storage. With the workspace lock enabled they are encrypted at rest with
  **AES-256-GCM**; the key is derived with **PBKDF2-HMAC-SHA256 (600,000
  iterations for new vaults)** plus HKDF domain separation. Existing vaults
  keep their stored iteration count and still unlock.
- Local Coach answers entirely on-device. New installs start in **Private**
  mode with Strict Offline Shield blocking cloud AI, external embeds/model
  downloads, and LAN AI. **Balanced** and **Connected** are explicit
  opt-ins with progressively broader, still category-scoped context.
- Assistant context is summary-first and previewable in Assistant →
  Advanced. Notes, mistake summaries, and saved-video titles are off by
  default in Balanced mode; raw notes remain off in Connected mode unless
  explicitly enabled. Credential/contact-shaped text is redacted and
  secret-like fields are stripped before provider use, on both client and
  server.
- Assistant chats follow the user's retention choice (7/30/90 days or
  until deleted; caps still apply). The AI-action audit stores redacted
  summaries only, is vault-backed, capped at 50 entries/90 days, and can be
  cleared in Privacy.
- Backups/exports contain workspace state only — **never API keys, passcodes,
  or tokens**. Import validation rejects backups containing credential-like
  fields, unsafe URLs, or excessive depth/size/complexity, and dangerous
  keys (`__proto__`, `constructor`, `prototype`) are stripped.

## What leaves the device (only when you use these features)

| Feature | What is sent | Where |
| --- | --- | --- |
| Personal Assistant (Gemini) | Your message, recent history, today's core summary, and only the context categories you enable | Google Gemini, via the app server (server key) or directly from your browser (your key) |
| YouTube search/analyze, NotebookLM parse, plan import | The query/text you submit | App server → Google Gemini |
| Catch-up | A minimized pace summary (metrics, next blocks, limited titles/goals/milestones), not the full workspace | App server → Google Gemini, or directly with your key |
| On-device AI model download | Nothing personal; downloads the model file | Hugging Face / jsDelivr (HTTPS only) |
| Local/LAN AI server | Prompts + enabled context | The local address **you** configured (public addresses are refused) |
| MCP `analyze_workspace_snapshot` | **The entire object you explicitly pass**; credential-like fields are rejected | The MCP server you connected to — only use a deployment you trust; prefer a minimized summary |

AI-proposed actions are allowlisted, argument-sanitized, previewed for
confirmation, and undoable. Auto-apply is off by default and, when enabled,
only executes low-impact additive actions; moves/completions/removals always
wait for review. Applied actions are recorded in a small local audit trail.

## API-key handling

- **Your browser key (BYOK):** **session-only by default** (removed when
  the tab closes) or persistently on the device if you choose it. Persistent
  storage is AES-256-GCM encrypted when the workspace lock is on, and
  **plaintext localStorage when it is off** — the UI warns about this
  explicitly. A saved key is not prefilled into the settings form, can be
  deleted in Privacy or Engines, is never included in backups/exports, and
  is sent only to `generativelanguage.googleapis.com`.
- **Server key (`GEMINI_API_KEY`):** read from the server environment only.
  Never commit it; `.env` is git-ignored and `.env.example` contains
  placeholders only.

## Safe deployment checklist

1. **Do not expose an unrestricted owner-funded Gemini key to the public
   internet.** The AI endpoints are same-origin checked for browsers and
   per-IP rate/concurrency limited with input caps and timeouts, but that is
   abuse *mitigation*, not authentication. For a public deployment, either
   omit `GEMINI_API_KEY` (users bring their own key or use Local Coach), or
   put platform/auth protection (e.g. your host's access control, a reverse
   proxy with auth) in front of `/api/*`.
2. Serve over HTTPS. Set `PUBLIC_BASE_URL` to your canonical origin so MCP
   discovery URLs never derive from request headers.
3. Only set `TRUST_PROXY=1` behind a proxy you control that strips/sets
   `X-Forwarded-*` headers; rate limiting and origin checks then use them.
4. Set `ALLOWED_ORIGINS` / `MCP_ALLOWED_ORIGINS` if a separate frontend or
   specific MCP clients must call the API cross-origin. MCP tools are
   read-only and credential-free; CORS defaults to `*` for client
   compatibility and can be restricted with `MCP_ALLOWED_ORIGINS`.
5. `HOST` defaults to `127.0.0.1` in development and `0.0.0.0` in
   production; override explicitly if your host requires it.
6. Keep dependencies updated (Dependabot is configured) and CI green
   (typecheck, tests, build, dependency audit, secret scan, CodeQL).

## Passcodes and backups

- New workspace passcodes require **8+ characters**; new encrypted-backup
  passphrases require **10+**. A memorable phrase beats a short PIN.
  Existing shorter passcodes/passphrases still unlock/restore.
- Failed unlock attempts trigger an escalating cooldown (15s doubling to a
  15-minute cap). This does not stop offline brute force — use a strong
  phrase, especially for backups you store elsewhere.
- There is no passcode recovery: it never leaves your device.

Production responses use CSP, `Referrer-Policy: no-referrer`, restrictive
Permissions-Policy, frame denial, and `Cache-Control: no-store` for API/MCP
responses. External links use `noopener noreferrer`; YouTube embeds use the
privacy-enhanced host and no-referrer. Discreet Mode is visual
shoulder-surfing protection only — it is not encryption and does not hide
content from assistive technology or someone controlling the device.

## Residual risks

- The LiteRT-LM WebGPU runtime loads from jsDelivr (pinned version) and model
  files from Hugging Face; CSP restricts script/connect origins, downloads
  are HTTPS-only with a 4 GB cap, and Hugging Face tokens are only sent to
  Hugging Face hosts — but you are still trusting those CDNs when you opt
  into on-device AI. Integrity hashes are not available for the generated
  `+esm` runtime bundle.
- LAN AI endpoints are plaintext HTTP on your local network by design
  (loopback/private addresses only, explicit user configuration, timeouts
  and response-size caps). Only connect to servers you run.
- Rate limiting is in-memory per instance; multi-instance deployments need
  platform-level limits as well.
- There is no account system or authenticated per-user server workspace.
  Live linked-AI access to personal data therefore cannot be safely offered
  by the public MCP endpoint yet; it needs scoped agent identity/auth,
  consent, revocation, and an encrypted sync or local-bridge design. Until
  then MCP personal-data analysis is manual snapshot-only and receives
  nothing by default.

## Reporting

Found a security issue? Please report it privately to the repository owner
rather than opening a public issue with exploit details.
