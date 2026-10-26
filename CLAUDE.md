# CLAUDE.md

Working notes for AI coding agents (and humans) in this repository.
`AGENTS.md` is the primary reference — read it first; this file only adds the rules that are easy to get wrong.

## What this project is

SIM Antrean Adminduk — a WhatsApp bot plus an operator dashboard for the population-administration
services of Disdukcapil Kota Tegal. Residents queue for a service through WhatsApp, district staff
verify the uploaded documents and process the ticket, and the dashboard shows the queue per district.

- Backend: Express + better-sqlite3, port 3001
- Bot: Baileys (WhatsApp Web), one number for the whole city
- Dashboard: Vite + React 19 SPA, port 3000 (dev) / served via backend port 3001 (production)
- Runtime: Node.js 18+, npm
- Timezone: Asia/Jakarta (WIB) everywhere
- Service locations: 5 — MPP, Tegal Timur, Tegal Selatan, Margadana (TPDK), and Kantor Disdukcapil (`DSC`). TPDK only serve KTP-el, KK, Surat Pindah, KIA, and IKD; MPP and Kantor Disdukcapil serve all 17 categories (`backend/src/constants/lokasiLayanan.js`).

## Commands

```bash
npm run init:all          # install root + backend + wa-bot + web-dashboard deps
npm run seed              # reference data (districts, categories, services, staff)
npm run seed:demo         # practice tickets in every status + sample PDFs
npm run seed:demo -- --clean   # wipe tickets + uploaded files
npm start                 # laptop dev/demo one-command: backend + bot + dashboard (banner prints accounts)
npm run dev:backend       # backend only  (:3001)
npm run dev:bot           # WhatsApp bot (QR scan)
npm run dev:web           # dashboard    (:3000)
npm test                  # module smoke + LID + session-key + notif-claim + report-schedule + API/dashboard flow + bot conversation logic
npm run test:api          # API/dashboard flow only (130 checks)
npm run test:session      # canonical session key, @lid vs phone (4 checks, no backend)
npm run test:notif        # notification claim/requeue lifecycle (10 checks, no backend)
npm run test:report       # scheduled report period/due logic (16 checks, no backend)
node tests/hpl-fields.mjs # HPL extra-field flow + date validation, fake backend (24 checks; needs E2E_ALLOW_MUTATION=1)
cd web-dashboard && node --test tests/*.test.mjs   # dashboard unit tests (11 checks)
npm run build:web         # build production static dashboard into dist/
```

## Staff Accounts & Passwords (All Petugas)

Default passwords for all staff accounts: `dukcapil123`

| Role | Username | Password | District Scope | Unit / Office |
|---|---|---|---|---|
| superadmin | `superadmin` | `dukcapil123` | All districts (Semua Wilayah) | Disdukcapil Kota Tegal (HQ) |
| petugas | `petugas_mpp` | `dukcapil123` | MPP (Mal Pelayanan Publik) | Gedung MPP Alaya Sewagati (Kemandungan) |
| petugas | `petugas_tt` | `dukcapil123` | Tegal Timur | TPDK Kec. Tegal Timur |
| petugas | `petugas_ts` | `dukcapil123` | Tegal Selatan | TPDK Kec. Tegal Selatan |
| petugas | `petugas_mg` | `dukcapil123` | Margadana | TPDK Kec. Margadana |

`npm test` needs a running backend. Port and bot API key are read from `backend/.env` automatically
(override with `E2E_BOT_KEY` / `E2E_BASE`). The suites are repeatable without restarting the backend:
WA numbers are unique per run, tokens are cached in `/tmp/dukcapil-e2e-tokens.json`, and a 429 from
the login rate limiter is treated as a correct response. Details: `docs/CARA_PAKAI.md` §6.

## Rules that matter here

1. **Timestamps use `datetime('now', '+7 hours')` (WIB explicit), NOT `'localtime'`.** On Windows,
   SQLite's `localtime()` does NOT honor `TZ=Asia/Jakarta` (C-runtime bug — returns ~UTC+1), so the
   project stores WIB via the explicit `+7 hours` modifier everywhere (schema defaults, services,
   routes, seed). Never wrap an already-WIB value in another `+7 hours`/`localtime` — that shifts the
   day. `process.env.TZ = 'Asia/Jakarta'` is still set for Node `Date` operations (daily report), not
   for SQLite.
2. **District scoping is enforced from the token, never from the query string.**
   `getKecamatanFilter()` derives the district from `req.user`; a `petugas` account must never see,
   open, verify, or download another district's ticket or document. Only `superadmin` sees everything.
3. **The server is the source of truth for document completeness.** The bot must ask the API which
   documents a ticket still needs (a bot restart must not block a resident who already uploaded).
4. **Multi-account/queue numbering is per service location per day** — the number is `[PREFIX]-[SEQUENCE]`
   and repeats across days by design; lookups take the newest ticket.
5. **Ticket status values** live in `backend/src/db/schema.sql` and are mirrored in the bot and
   dashboard. Adding a status means updating all three, plus `web-dashboard/src/lib/utils.js`
   (see `DIAMBIL`, the optional post-`SELESAI` "handed to warga" state, for a worked example).
6. **Two "grok"-style traps are not relevant here, but two real ones are:** the backend serves
   uploaded files from the root path `/uploads/:filename` (not `/api/uploads/...`), and every
   `count`/`limit` coming from a query string is coerced with `toPositiveInt` (cap 1000).
   Also: **each service must load its own `.env`** (`backend/src/index.js` calls `dotenv.config()`;
   `wa-bot/src/index.js` uses `import 'dotenv/config'` as its FIRST import — a body-level
   `dotenv.config()` there would run too late, see `AGENTS.md` Configuration). Without it `BOT_API_KEY` is empty, the backend answers 401 to every
   bot request, and the bot looks connected but cannot reply. `.env` files are never committed, so a
   fresh clone/zip must create them (see `docs/CARA_PAKAI.md` §1).
7. **Code, identifiers and commit messages in English.** Indonesian is correct for anything a
   resident or operator reads (WhatsApp messages, dashboard labels) and for the guides in `docs/`
   and `tests/`, which the operator must be able to follow.

## Boundaries

Never touch or commit: `.env`, `backend/data/dukcapil.db`, `backend/uploads/`, `wa-bot/auth/`,
`node_modules/`, `web-dashboard/dist/`.

## Dashboard conventions

- Clean login interface: no demo quick-fill helper buttons; credentials must be entered manually
  or looked up in README / CARA_PAKAI / startup banner.
- Labels are factual Indonesian — no invented status indicators (no pulsing dots, no "Live"
  or "Node" claims). Keep the look formal; skeletons are fine, fake "live" badges are not.
- Statistics must mean what the label says: `statusCountsToday` is for "today" cards while
  `statusCounts` covers all dates, and `byKecamatan` counts only tickets still running.
- Times are rendered as WIB explicitly (`web-dashboard/src/lib/utils.js`), not in the laptop's zone.
- `vite.config.js` sets up reverse-proxy to `http://localhost:3001` for `/api` and `/uploads` during development.
- Database state defaults to fresh & clean (0 citizen tickets/uploads). Running `seed:demo` is strictly
  optional for rehearsals, and `seed:demo -- --clean` wipes it clean again.

## Services handled by Superadmin alone

A sub-service flagged `khusus_superadmin` (currently HPL / Hari Perkiraan Lahir, category 17) is worked
only by the Superadmin. It has its own dashboard page (`/hpl`, sidebar "Kelola HPL") and its tickets are
excluded from the general queue list AND from `stats/summary` for EVERY role — otherwise the Ringkasan
counts would disagree with what the queue shows. Officers get 403 on the ticket detail by direct URL.
HPL is a REGISTRATION service: there is no document to hand over, so the ticket is usually closed
(DIAMBIL) long before the due date. Its reminders therefore ignore ticket status (only INVALID and
CANCELED suppress them) — do not "fix" that by tying reminders to OPEN_STATUSES.
Because the value of the service is the collected REGISTRANT LIST, `/hpl` has `Excel` and `PDF`
export buttons that dump every row matching the active filters (not just the visible page). The PDF
is A4 landscape with the letterhead repeated per page; keep NIK columns wide enough that a 16-digit
number never wraps, and keep `margin.bottom` at 42 mm so the signature block never gets pushed
onto a page of its own.

`DIAMBIL` is service-dependent and must NOT be unified: for `khusus_superadmin` tickets (HPL) it
reads "Sudah Melaporkan" because no physical document exists; all other services keep
"Sudah Diambil Warga". Signature blocks on exported/printed reports read **"Kepala Dinas"**.
Extra input fields (e.g. parent NIKs, health facility, due date) live in `sub_layanan.field_tambahan_json` and the
answers in `pengajuan.data_tambahan` — JSON columns, deliberately no new tables.

## Officer messages go out through the bot number

`POST /api/pengajuan/:id/pesan` queues a free-form message into the existing notification queue
(`riwayat_status`), so the bot delivers it from the OFFICIAL number and the officer's personal number is
never used. Two rows are written per message: `NOTIF_QUEUED` for delivery and `PESAN_PETUGAS` as the audit
row the Timeline displays (the Timeline hides `NOTIF_*`). Replies from residents do NOT reach the
dashboard — the bot handles them as ordinary messages, so templates must tell residents which bot command
to type. Message delivery is fire-and-forget: there is no read/delivery receipt tracking.

## Known limitations (by scope, not oversights)

- NIK is format-checked (16 digits) only; there is no connection to the real population database.
- Uploaded documents are served via the root path `/uploads/:filename` behind JWT auth + kecamatan scoping (see rule 6). The random filename is a defense-in-depth layer, not the access boundary.
- Conversation state is stored as JSON files under `wa-bot/data/conversations/`.
- Continuous (24/7) operation needs three things the repo does not set up by default: a journald size cap (Baileys logs are verbose — 762 MB in 12 days on the test VM), a scheduled DB backup via `VACUUM INTO` (never `cp`; the DB runs in WAL mode), and bot monitoring (a `loggedOut` event stops the bot permanently with no auto-reconnect). Guidance: `docs/CARA_PAKAI.md` §10.
- Outgoing WA messages are cached (last 256 **text** payloads) in `wa-bot/data/outgoing-cache.json` so Baileys can re-send a message the recipient failed to decrypt (the *"Menunggu pesan ini..."* placeholder). Persisted atomically and survives restarts; **file only, no DB/schema change**. Placeholders stuck before the cache existed cannot be repaired (WhatsApp has no API for that).

## Production (VPS)

systemd units `dukcapil-backend.service` + `dukcapil-bot.service` are installed directly on the VPS
(`enabled`, `Restart=always`, env via `EnvironmentFile`; the old `deploy/` folder was removed).
Both units run an `ExecStartPre` single-instance guard that kills any other `node src/index.js` with
the same WorkingDirectory before starting — never run the bot manually alongside systemd, two Baileys
clients on one session get rejected with WhatsApp status 440 and reconnect-loop. `npm start` is for
the laptop only (dev/demo on Windows), not the VPS. Backend binds `HOST` (default `127.0.0.1`).

