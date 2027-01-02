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
- Local Coach answers entirely on-device. New installs start in
  **Balanced** mode (Server AI by default, Strict Offline Shield off) so
  no setup is needed; existing installs keep their stored choice.
  **Private** mode enables Strict Offline Shield, blocking cloud AI,
  external embeds/model downloads, and LAN AI. **Connected** allows
  progressively broader, still category-scoped context.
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
| Linked AI (MCP) scoped summary | Only the categories you enable and explicitly copy/download; notes/recall answers/secrets excluded | The MCP client/chatbot you paste it into |
| Linked AI action packet | Proposal JSON you paste back into the app for validation/preview/approval | Stays in this browser's approval queue/audit; nothing auto-applies |
| MCP packet tools | Packet JSON you pass to stateless create/validate helpers | The MCP server you connected to; no storage or application |
| MCP `analyze_workspace_snapshot` (legacy, off by default) | **The entire object you explicitly pass**, only if deployment sets `MCP_ENABLE_SNAPSHOT_ANALYSIS=1`; credential-like fields rejected | The MCP server you connected to — only use a deployment you trust |

AI-proposed actions are allowlisted, argument-sanitized, previewed for
confirmation, and undoable. Built-in Assistant auto-apply is off by default
and, when enabled in Connected mode, only executes low-impact additive
actions; moves/completions/removals always wait for review. Linked-AI
packets are stricter: scoped by proposal permission, capped (20 KB / 10
actions), fingerprinted against duplicates, expired after 7 days, and
**never auto-applied**. Private Mode (linked or global) blocks sharing/import
and cancels pending proposals. Applied actions are recorded in small local
audit trails with their source.

## API-key handling

- **Your browser key (BYOK):** **session-only by default** — kept in
  current page memory only and lost on reload or when the tab closes.
  Persistent storage is available only as AES-256-GCM ciphertext inside the
  workspace passcode vault; without the lock, saving falls back to memory
  only and the key is **never written to sessionStorage or localStorage**.
  Legacy web-storage copies are migrated to memory or the encrypted vault
  and removed. Removing the passcode moves the key to page memory only.
  A saved key is not prefilled into the settings form, can be deleted in
  Privacy or Engines, is never included in backups/exports, and is sent
  only to `generativelanguage.googleapis.com`.
- **Server key (`GEMINI_API_KEY`):** read from the server environment only.
  Never commit it; `.env` is git-ignored and `.env.example` contains
  placeholders only. `GEMINI_MODEL` may override the model, but only a
  strict `gemini-*` name is accepted (anything else falls back to the
  built-in default), and the configured model is never exposed in
  `/api/health` or API responses. Server-key authentication/permission
  failures surface as a friendly `503`, never as a user-blaming `401`.

## Safe deployment checklist

1. **Do not expose an unrestricted owner-funded Gemini key to the public
   internet.** The AI endpoints are origin checked for browsers (same-origin,
   the exact Capacitor WebView origins, and `ALLOWED_ORIGINS`; no wildcard
   CORS) and limited per-IP, per expensive route, and by server-wide
   rate/concurrency budgets (`AI_GLOBAL_PER_MINUTE`,
   `AI_GLOBAL_CONCURRENCY`, `AI_EXPENSIVE_PER_MINUTE`) charged in
   cost-weighted units (chat/catch-up 1, analyze/parse/import 2, grounded
   search 3), plus an in-memory daily unit budget
   (`AI_DAILY_BUDGET_UNITS`, UTC day, per instance), with input caps,
   provider output caps (text/actions/citations/flashcards and
   `max_output_tokens`), client-disconnect cancellation and route
   deadlines, and provider timeouts (`AI_TIMEOUT_MS`) — but that is abuse *mitigation*, not
   authentication. For a public deployment, either
   omit `GEMINI_API_KEY` (users bring their own key or use Local Coach), or
   put platform/auth protection (e.g. your host's access control, a reverse
   proxy with auth) in front of `/api/*`.
2. Serve over HTTPS. Set `PUBLIC_BASE_URL` to your canonical origin so MCP
   discovery URLs never derive from request headers.
3. Only set `TRUST_PROXY=1` behind a proxy you control that strips/sets
   `X-Forwarded-*` headers; rate limiting and origin checks then use them.
   On hosted platforms such as Cloud Run this is normally required —
   without it every client appears to share the proxy's IP and per-IP
   limits collapse into one bucket. The server warns at startup in
   production when it is unset.
4. Set `ALLOWED_ORIGINS` if a separate frontend must call `/api`
   cross-origin (exact origins only; wildcards are ignored). The packaged
   Capacitor app origins (`https://localhost`, `http://localhost`,
   `capacitor://localhost`) are always allowed exactly. MCP tools are
   read-only and credential-free, but browser-based MCP clients must be
   allowlisted with `MCP_ALLOWED_ORIGINS` — there is no wildcard CORS;
   non-browser MCP clients send no `Origin` and need no entry.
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
responses. Every response carries an `X-Request-Id`, and HTTP errors use
one shape (`{ error, code, requestId }`); API/MCP POSTs with a body must
be `application/json` (`415` otherwise). Hashed `/assets/*` files are
cached immutably for a year while `index.html` and other unhashed files
revalidate (`no-cache`); missing files return JSON 404s rather than the
SPA shell. Static assets and the SPA fallback are each behind a generous
per-IP rate limiter (`STATIC_PER_MINUTE`). The server sets
header/request timeouts and drains in-flight requests on SIGTERM/SIGINT.
YouTube oEmbed lookups are singleflighted per video, response-size /
content-type bounded, field-sanitized (thumbnail must be this video's
`i.ytimg.com` URL), and cached in bounded TTL caches including
short-lived negative results. MCP request bodies are capped at 1 MB with
a 256 KiB per-tool-argument limit, JSON-RPC batches charge the rate
limiter per message, message shape is strictly validated (method/id/
params), POSTs have per-client and global concurrency caps
(`MCP_CONCURRENCY_PER_CLIENT`, `MCP_CONCURRENCY_GLOBAL`), and discovery
GETs are lightly rate-limited. Credential-shaped text is redacted
server-side from YouTube/NotebookLM/import inputs before provider use,
and provider citations are filtered to credential-free `https:` URLs
(capped count/length). External links use `noopener noreferrer`; YouTube
embeds use the privacy-enhanced host and no-referrer, and both the embed
iframe URL and library thumbnail URL are re-validated at the DOM sink
(https youtube/youtube-nocookie `/embed/` path; https
`i.ytimg.com/vi/<id>/…` thumbnail) with a safe fallback. Discreet Mode is visual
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
- Rate limiting (including the global AI budgets) is in-memory per
  instance; multi-instance deployments need platform-level limits as well,
  and the effective global budget scales with instance count.
- Credential redaction is best-effort pattern matching; it cannot catch
  every secret shape, so never paste real credentials into AI inputs.
- There is no account system or authenticated per-user server workspace.
  Live linked-AI access to personal data therefore cannot be safely offered
  by the public MCP endpoint yet; it needs scoped agent identity/auth,
  consent, revocation, and an encrypted sync or local-bridge design. Phase 1
  is deliberately manual/local-first and receives nothing by default. Once a
  user copies a scoped summary to an external client, that client's privacy
  policy controls its copy; the app cannot enforce Private Mode retroactively
  on text already shared.

## Reporting

Found a security issue? Please report it privately to the repository owner
rather than opening a public issue with exploit details.
