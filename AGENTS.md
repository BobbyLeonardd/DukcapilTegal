# Dukcapil Kota Tegal Dashboard

## Overview
WA Bot + Web Dashboard for Dukcapil Kota Tegal antrean administrasi kependudukan per kecamatan.

- **Purpose**: Digital antrean system for 32 administrasi kependudukan services (17 categories) across 5 lokasi pelayanan (4 TPDK kecamatan + Kantor Disdukcapil) in Kota Tegal
- **Stack**: Node.js (Express + Baileys + Vite + React 19), SQLite (better-sqlite3), Tailwind CSS
- **Runtime**: Node.js 18+
- **Package Manager**: npm

## Architecture
```
WA Bot (Baileys)  →  Backend API (Express)  →  SQLite DB
                         ↑
Web Dashboard (Vite SPA) ←  Backend API (Express)
```

- 1 WA bot number, 1 backend, 1 DB, 1 dashboard
- 2 roles: `superadmin` (all kecamatan) + `petugas` (per-kecamatan filter)
- Nomor antrean format: [KECAMATAN_CODE]-[SEQUENCE] e.g. MPP-001

### Lokasi pelayanan & kategori (revisi IT Disdukcapil, 26-10-2026)

- Tabel `kecamatan` = daftar **lokasi pelayanan**: MPP (`MPP`), Tegal Timur (`TT`), Tegal Selatan (`TS`), Margadana (`MG`), dan Kantor Disdukcapil (`DSC`).
- TPDK kecamatan (`TT`/`TS`/`MG`) hanya melayani 5 kategori: KTP-el, KK, Surat Pindah, KIA, IKD (id 1, 2, 3, 4, 12).
- MPP dan Kantor Disdukcapil melayani **semua** kategori.
- Aturan ini hidup di `backend/src/constants/lokasiLayanan.js` dan `wa-bot/src/constants/layanan.js` — ubah keduanya bersamaan, plus assertion di `tests/api-surface.mjs`.
- `GET /api/layanan?kecamatan_id=<id>` memfilter kategori sesuai lokasi; `POST /api/bot/pengajuan` menolak 400 untuk kategori yang tidak dilayani lokasi itu.
- Di dashboard, filter Antrean memakai istilah **Tempat** (bukan Kecamatan) karena isinya termasuk MPP dan Kantor Disdukcapil.

## Commands

### Setup
```bash
# Install all deps (root + subdirectories)
npm run init:all

# Seed reference data (districts, categories, services, staff accounts)
npm run seed

# Optional: fill the dashboard with practice tickets (all statuses) + sample PDF files
npm run seed:demo          # add practice data
npm run seed:demo -- --clean   # remove all tickets and uploaded files
```

### Testing
```bash
npm test              # full: smoke + lid-map + session-key + notif-claim + report-schedule + timezone + e2e-api + expiry-warning + e2e-bot + bot-upload-step + completion-flow + menu-resume + e2e-flow + api-surface
npm run test:api      # API/dashboard flow only (130 checks)
npm run test:bot      # bot conversation logic, fake socket (33 checks, incl. LID identity)
npm run test:completion  # end of flow: SELESAI only once every required document is complete, MENU after that (23 checks, no backend)
npm run test:menu-resume  # MENU mid-upload keeps progress; a lost bot session is restored from the backend (20 checks, no backend)
npm run test:expiry-warning  # WhatsApp warning before a stale ticket is auto-closed; idempotent (26 checks, needs backend + test DB)
npm run test:flow     # resident flow through a real backend (56 checks)
node tests/hpl-fields.mjs  # HPL extra-field flow + date validation, fake backend (24 checks; needs E2E_ALLOW_MUTATION=1)
npm run test:surface  # every endpoint + input validation + LID auto-heal + login rate limit
                      #   + HPL menu scoping + officer-message endpoint (107 checks)
npm run test:tz       # WIB locked regardless of host timezone (23 checks)
npm run test:lid      # LID→phone resolution, persistence, canonical key (18 checks, no backend)
npm run test:session  # canonical session key: @lid and phone JID share one state (4 checks, no backend)
npm run test:notif    # notification claim/requeue/attempt-cap lifecycle (10 checks, no backend)
npm run test:report   # scheduled report period/due logic, all 4 frequencies (16 checks, no backend)
npm run test:smoke    # module import check only
cd web-dashboard && node --test tests/*.test.mjs   # dashboard unit tests (11 checks; NOT part of npm test)
```
Requires a running backend (port & bot API key are read automatically from `backend/.env`). `npm test` WRITES to the DB — run against a test DB only; `e2e-api` refuses a non-"test" `DB_PATH` unless `E2E_ALLOW_MUTATION=1`. Details: `docs/CARA_PAKAI.md` §6.

### Development
```bash
# One command for the laptop (dev/demo/Windows): backend + bot + Vite dashboard, banner prints
# the petugas accounts at startup. This is THE local run flow — do NOT use it on the VPS.
npm start

# Or individually:
npm run dev:backend   # Express API on :3001
npm run dev:bot       # WA Bot Baileys
npm run dev:web       # Vite SPA dashboard on :3000
```

### Build
```bash
npm run build:web     # build production static dashboard into dist/
```

## Conventions
- **Language**: All files in English (code, comments, docs). Indonesian only for WA bot user-facing messages.
- **File naming**: kebab-case for files, camelCase for JS variables, PascalCase for React components
- **DB tables**: snake_case (e.g. `pengajuan`, `dokumen_upload`)
- **API routes**: `/api/<resource>` RESTful
- **Auth**: JWT in `Authorization: Bearer <token>` header
- **File uploads**: saved to `backend/uploads/`, served via static route
- **Status values**: `DIAJUKAN` → `MENUNGGU_VERIFIKASI` → `VALID`/`INVALID` → `DIPROSES` → `SELESAI` → (`DIAMBIL` optional, only from `SELESAI`); `CANCELED` (warga cancel from DIAJUKAN); `DOKUMEN_DIUPLOAD` is audit-log entry only, not a pengajuan status
- **Dashboard labels are Indonesian and factual**: sidebar = `Ringkasan Operasional`, `Antrean dan Verifikasi`, `Arsip dan Riwayat`. No fake status indicators (no pulsing dots, no "Live"/"Node" claims) — keep it formal, not flashy.
- **Clean login & fresh database**: Login page is a clean formal form without demo quick-fill buttons. Database defaults to fresh/clean state (0 warga/pengajuan/tiket); tickets are created naturally through the WhatsApp bot. Practice dummy data can be added via `npm run seed:demo` and wiped via `npm run seed:demo -- --clean`.
- **Bot commands**: `BANTUAN` = panduan lengkap, does NOT reset the session (safe mid-flow); `HALO`/`MENU` = restart to main menu; `KEMBALI`/`BATALKAN` (step back, one level — from `input_nama` it goes to NIK, from `await_rating` rating context is kept); `STATUS [nomor]`, `ULANG [nomor]` (reopen INVALID), `BATAL [nomor]` (cancel DIAJUKAN), `LANJUT [nomor]` (resume DIAJUKAN after bot restart), `SYARAT` (browse requirements), `INFO` (location & hours); NIK flow has confirm step (`YA`/`ULANGI`); rating prompt may be answered later — typing 1-5 at `idle` without context makes the bot fetch the newest rateable (SELESAI/DIAMBIL, unrated) ticket and submit. Incoming messages are unwrapped with `normalizeMessageContent` BEFORE extraction (ephemeral/documentWithCaption/viewOnce would otherwise be silently ignored); unknown non-content message types get an explicit "Format pesan ini belum didukung..." reply, only reactions/protocol/device-sync stay silent.

## Boundaries
**NEVER touch:**
- `.env` files (contains secrets)
- `backend/data/dukcapil.db` (live database)
- `backend/uploads/` (user uploaded documents)
- `wa-bot/auth/` (Baileys session files)
- `node_modules/`

## Configuration
- **Each service loads its own `.env`** — `wa-bot/src/index.js` uses `import 'dotenv/config'` as the FIRST import (ESM hoists imports before body statements, so a body-level `dotenv.config()` is too late: module-level `const`s reading `process.env` would capture empty values, breaking `BOT_API_KEY`). `wa-bot/src/services/api.js` reads `BOT_API_KEY`/`BACKEND_API_URL` LAZILY inside `request()` for the same reason — do not revert to a module-level `const`. `.env` files are git-ignored and **not** shipped in the zip — a fresh copy must create `backend/.env` and `wa-bot/.env` with the **same** `BOT_API_KEY`, otherwise every bot request returns 401. Steps: `docs/CARA_PAKAI.md` §1.
- Backend port: 3001 (configurable via `BACKEND_PORT` in `.env`)
- Web dashboard port: 3000 (Vite dev server default, or :3001 served static via Express in production)
- WA bot: QR scan via terminal. On `connection: close` the bot distinguishes a transient drop (logs `Connection closed (status=...). Reconnecting otomatis...`, self-heals) from `loggedOut` (logs `SESI WHATSAPP LOGGED OUT` — no auto-reconnect; rescan needed). To reset the WA session: stop the bot process (`Ctrl+C`) → `node wa-reset.cjs` (removes `wa-bot/auth`) → `npm run dev:bot` (or `npm start`) → scan the new QR in the terminal.
- File upload limit: 5MB
- Allowed upload types: jpeg, png, pdf
- Timezone: all timestamps are **Asia/Jakarta (WIB)** via `datetime('now', '+7 hours')` in SQL (NOT `'localtime'`). On Windows, SQLite's `localtime()` ignores `TZ=Asia/Jakarta` (C-runtime bug → returns ~UTC+1, ~6h behind WIB), so the project uses the explicit `+7 hours` modifier everywhere (schema defaults, services, routes, seed). Never wrap an already-WIB value in another `+7 hours`/`localtime` (shifts the day). `process.env.TZ = 'Asia/Jakarta'` is still set for Node `Date` ops (daily report), not SQLite.
- WA number (`no_wa`): WhatsApp privacy may deliver 1:1 messages with a **LID** (`xxx@lid`) instead of the phone number. The bot resolves LID→phone from the message key's `senderPn` (with the `chats.phoneNumberShare` event as a fallback) and stores the real phone (`62...`) as `no_wa`; `resolveWargaNo(jid, senderPn)` is used at every no_wa capture point. If unresolved yet, it falls back to the LID (ownership stays consistent). Never revert to `jid.split('@')[0]`.
- **LID resolution is senderPn-first, persisted, and self-healing**: the reliable source is `msg.key.senderPn` (Baileys sets it from the stanza `sender_pn`); `chats.phoneNumberShare` only fires for the `SHARE_PHONE_NUMBER` protocol, so it alone is not enough. The mapping is persisted to `wa-bot/data/lid-map.json` (survives restart) and reported to `POST /api/bot/lid-map` so existing `warga`/`pengajuan` rows that were saved as a LID get repaired (dashboard shows the real number). The notification poller **holds** sends while `no_wa` is not a phone number (`^62\d{8,14}$`) — it never sends to a bogus JID and retries once the mapping is known. This is what keeps the "Selesai" notification going to that one warga's number and nowhere else.
- **Outgoing-message cache (retry support)**: Baileys only re-sends a message when `getMessage` is provided; without it, a recipient that fails to decrypt sees a permanent *"Menunggu pesan ini..."* placeholder. `wa-bot/src/index.js` keeps the last 256 outgoing **text** payloads in a `Map` (`sentMessageCache`), wires `getMessage: getMessageForRetry` into `makeWASocket`, and wraps `sock.sendMessage` via `trackOutgoingMessages()` to record `{jid, content}` per message id. The cache is persisted to `wa-bot/data/outgoing-cache.json` (atomic write-then-rename, debounced 300ms) so it survives bot/VM restarts — **file only, no DB/schema change** (ERD 11 tables / LRS stay frozen). Path resolution MUST use `fileURLToPath`, never `URL.pathname`: the project path contains a space (`semester 5`) which `pathname` percent-encodes to `%20` and breaks the write. Only text payloads are cached (media Buffers cannot be JSON-serialized). Replay builds the proto with `generateWAMessageContent(content, { upload: sock.waUploadToServer })`. Placeholders stuck BEFORE the cache existed cannot be repaired — WhatsApp exposes no API to delete a bubble on the recipient's device. Diagnose with `journalctl -u dukcapil-bot | grep 'Retry pesan'`: `ada di cache, kirim ulang` means the fix worked; `TIDAK ada di cache` for an old message is expected (no copy was ever stored).
- Pickup location must follow the service, not an assumption: `sub_layanan.lokasi = 'kantor_pusat'` (10 services, e.g. non-Muslim marriage, child adoption, akta corrections) is only served at the Disdukcapil office, so warga notifications must NOT say "kantor kecamatan". Verified by `npm run test:flow`.
- Login rate limit counts **failed** attempts only (per IP + account). A correct password is always served and clears the counter, so demoing multiple accounts never locks anyone out.
- Status flow ends at `SELESAI` (documents ready for pickup). Petugas may OPTIONALLY mark `DIAMBIL` (`PATCH /api/pengajuan/:id/diambil`, allowed only from `SELESAI`) once the file is handed to the warga. `DIAMBIL` sends NO WhatsApp notification and does not change rating — rating is still prompted at `SELESAI`. If you add a new post-`SELESAI` action, remember the DetailPage rating card is rendered for both `SELESAI` and `DIAMBIL`.
- **Running a second backend for tests**: the port variable is `BACKEND_PORT`, not `PORT` (a `PORT=` override is ignored and the process dies trying to bind 3001). Start it as `BACKEND_PORT=3099 DB_PATH=/tmp/dukcapil_test.db node src/index.js` from `backend/`. It shares the production cwd, so the production unit's `ExecStartPre` single-instance guard WILL kill it: the guard kills any other `node src/index.js` in that directory. Restarting `dukcapil-backend` therefore silently takes down the test backend (`ss -ltn | grep 3099` comes back empty, its log just stops). Start the test backend AFTER any production restart and re-check its health before running a suite.
- Ticket expiry: `STALE_TICKET_HOURS=72` (wa-bot env; stale DIAJUKAN tickets expire — the bot passes it to the backend `/maintenance/expire` route, whose fallback default is 72). `STALE_WARN_HOURS` (default 12) sends a WhatsApp warning that many hours BEFORE the deadline, so a warga who stopped mid-upload still has time to continue instead of losing the ticket silently — `EXPIRED` itself produces no notification, and the warga would otherwise only find out by typing `STATUS`. The sweep warns first, then closes; only the window `(deadline - warn) .. deadline` is warned, so a ticket already past the deadline is closed and never warned late. The warning goes through `queueNotification(..., { kind: 'expiry_warning' })`, and that marker in `meta` also makes it idempotent (one warning per ticket, however often housekeeping runs). Keep `STALE_WARN_HOURS` below the housekeeping interval (6h) or tickets can slip past the window unwarned. Tested by `test:expiry-warning`.
- Scheduled report is **dashboard-configurable** (`pengaturan_laporan` table, Superadmin-only `GET/PUT /api/pengaturan/laporan`): `enabled`, `frequency` (daily/weekly/monthly/yearly), `hour` (WIB), plus conditional `weekday`/`day_of_month`/`month` and `recipient`. The bot reads it every 5 min via `GET /bot/report/config` (no restart) and marks the sent period via `POST /bot/report/sent` (`last_sent_period` prevents double-send; local `reportDikirimLokal` set bounds resend when the mark fails). `SUPERADMIN_WA` env is only a fallback recipient. Period/due logic is a pure module (`wa-bot/src/services/reportSchedule.js`, tested by `test:report`; monthly/yearly day-of-month 29-31 is clamped to the last day of the month).
- Seed is **idempotent**: `kelurahan` has a unique index per kecamatan, so repeated `npm run seed` keeps 27 rows (without it, duplicates used to multiply)
- Backend binds `HOST` env (default `127.0.0.1`). Set `HOST=0.0.0.0` in `backend/.env` only when the dashboard must be reached directly from another device.
- **Production = systemd units installed directly on the VPS** (the `deploy/` folder was removed): `dukcapil-backend.service` + `dukcapil-bot.service`, `enabled` (boot autostart) + `Restart=always` (crash autorestart), env via `EnvironmentFile` from each `.env`.
  - Both units carry an `ExecStartPre` **single-instance guard**: any other `node src/index.js` whose cwd matches that unit's WorkingDirectory is killed before start — prevents the double-bot conflict (two Baileys clients on one session get rejected by WhatsApp with status 440 and reconnect-loop).
  - `UMask=0077` keeps freshly written PII files (uploads, DB WAL, bot sessions) owner-only.
- **24/7 operation (when the system is not merely demoed)**: journald is left at its default, so the verbose Baileys logs grow unbounded — on the test VM the journal reached 762 MB in 12 days. Cap it with `SystemMaxUse=200M` under `/etc/systemd/journald.conf.d/`. There is **no scheduled DB backup** in the repo: add a daily `VACUUM INTO` (never `cp` — WAL mode loses the newest transactions). `Restart=always` only covers crashes: a `loggedOut` event (`SESI WHATSAPP LOGGED OUT`) stops the bot on purpose and never reconnects, so the bot must be monitored rather than merely auto-restarted. Continuous uptime is **safer** than cycling — restarts are the main trigger for undecryptable WhatsApp messages. Full guide: `docs/CARA_PAKAI.md` §10. **Backup must include `backend/uploads/`, not just the DB** — documents live on disk, so a DB-only backup restores tickets whose files are gone. Retention: housekeeping prunes conversation state (7 days), orphan tmp files (24 h), and superseded uploads (immediately); it NEVER deletes citizen documents, which is a policy decision for the agency, not the app. Measured growth: ~49 KB of documents per ticket and ~42 KB of WhatsApp session per number — roughly 1 GB for 10k tickets + 10k residents.
  - diagnose via `journalctl -u dukcapil-bot -f` / `systemctl status dukcapil-backend`; loose copies of the actual units sit in `/etc/systemd/system/*.bak` on the VPS — recreate from `AGENTS.md` this section if the VPS is ever rebuilt.
- **Report artifacts (Arsip page, superadmin)**: `Ekspor Data Excel` generates a styled `.xls` (Office HTML flavor) with kop surat, summary, A4 Portrait page setup baked in (PaperSizeIndex 9, no Landscape, Scale 60); NIK & WA columns are forced to text format (`mso-number-format '@'`) so 16-digit numbers never collapse into scientific notation. `Cetak / PDF` opens A4 **portrait** report with the same kop + KPI + signature block; HTML is UTF-8 `<meta charset>` + Blob charset (star glyph mojibake previously came from a missing charset).
- **HPL export (`/hpl` page, superadmin)**: `Excel` and `PDF` buttons export EVERY row matching the active filters (status tab + search) by paging `/api/pengajuan/hpl` at `limit=1000` — never just the visible page. Columns include the registrant data from `data_tambahan` (parents' NIK/name, fasyankes name/address, `tanggal_hpl`). Excel uses the same Office-HTML `.xls` recipe as the Arsip page. PDF uses `jspdf` + `jspdf-autotable` via **dynamic import** so the page bundle stays small; A4 landscape, letterhead redrawn on every page through `didDrawPage`, footer `Halaman i dari N`.
  - Layout constraints that are load-bearing, not cosmetic: NIK columns need >=21 mm + `fontSize 5.1` or the 16 digits wrap and become unreadable when copied out of the PDF; total column budget must stay under 281 mm (A4 landscape printable width); letterhead rule, `tableWidth`, and the signature block must all be positioned from the same `MARGIN + LEBAR_TABEL` value; `margin.bottom: 42` reserves room so the signature block can never land alone on a trailing page — do NOT patch that with `addPage()`.
  - Verify with two layers: (1) functional — Playwright login, click, then parse the `.xls` / run `pdftotext` and assert columns, rows and that every NIK appears intact (a 15-digit prefix match must be zero); (2) multi-page — `page.route('**/api/pengajuan/hpl?*')` returning ~120 synthetic rows, then assert page count, letterhead count == page count, footer count == page count, and first/last rows present. Production DB holds only a handful of HPL tickets, so pagination is untestable without route interception. NIK wrapping and header wrapping are invisible to `pdftotext` — render with `pdftoppm` and review visually.
- **`DIAMBIL` means different things per service type — do NOT unify the label.** HPL is a registration service with no physical document, so for `khusus_superadmin` tickets `DIAMBIL` reads **"Sudah Melaporkan"**; every other service keeps **"Sudah Diambil Warga"**. The branch lives in three places and all three must stay in sync: `labelStatusHpl()` in `HplPage.jsx` (list tab, table, both exports), `isHpl` in `DetailPage.jsx` (badge, action copy, confirm dialog), and `r.khusus_superadmin` in `wa-bot/src/handlers/message.js` (STATUS reply + ANTREAN list). The bot learns the flag from `khusus_superadmin` in the `/bot/pengajuan/:nomor/status` and `/bot/pengajuan/mine` responses — a response field, not a schema change.

## Wilayah / Kecamatan Codes
| Code | Wilayah Kerja / Kecamatan | Prefix |
|------|---------------------------|--------|
| MPP  | MPP (Mal Pelayanan Publik) | MPP |
| TT   | Tegal Timur               | TT     |
| TS   | Tegal Selatan             | TS     |
| MG   | Margadana                 | MG     |

## Petugas Accounts
| Role        | Username     | Password      | Wilayah Kerja / Kecamatan |
|-------------|--------------|---------------|---------------------------|
| superadmin  | superadmin   | dukcapil123   | All                       |
| petugas     | petugas_mpp  | dukcapil123   | MPP (Mal Pelayanan Publik) |
| petugas     | petugas_tt   | dukcapil123   | Tegal Timur               |
| petugas     | petugas_ts   | dukcapil123   | Tegal Selatan             |
| petugas     | petugas_mg   | dukcapil123   | Margadana                 |
