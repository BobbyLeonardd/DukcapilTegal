# Web Dashboard Guidelines

For complete system instructions, refer to root [`../CLAUDE.md`](../CLAUDE.md) and [`../AGENTS.md`](../AGENTS.md).

## Pages that are Superadmin-only

`/hpl` ("Kelola HPL", with Excel + PDF export of the registrant list) and `/lokasi` ("Titik Layanan & Jemput Bola") are visible only to the
Superadmin. HPL (Hari Perkiraan Lahir) tickets live ONLY on `/hpl` — they are excluded from the
general queue list and from `stats/summary` for every role. A Superadmin-only page must guard its
`fetchData` with an early return on `!isSuperadmin`; otherwise the page still fires API calls as an
officer and shows an error toast behind the access-denied screen.

HPL is a REGISTRATION service: there is no document to hand over, so the useful column on `/hpl`
is the due date (`tanggal_hpl` from `data_tambahan`, shown with an H-n badge and sorted
nearest-first), not the ticket status — status stays in the filter tabs and on the detail page.
Due-date reminders (H-30/H-14/H-7/H-3/H-1/day 0/H+7) are queued by the backend and deliberately
ignore ticket status: only INVALID and CANCELED suppress them.

Officers reach residents through `POST /api/pengajuan/:id/pesan` (the "Kirim Pesan ke Pemohon"
modal on the detail page). Messages go out from the OFFICIAL bot number via the existing
notification queue — never the officer's personal number. Replies from residents do NOT reach the
dashboard; the bot handles them as ordinary messages.

## Staff Accounts & Default Passwords

Password for all accounts: `dukcapil123`

| Role | Username | Password | District Scope | Unit / Office |
|---|---|---|---|---|
| superadmin | `superadmin` | `dukcapil123` | All districts (Semua Wilayah) | Disdukcapil Kota Tegal (HQ) |
| petugas | `petugas_mpp` | `dukcapil123` | MPP (Mal Pelayanan Publik) | Gedung MPP Alaya Sewagati (Kemandungan) |
| petugas | `petugas_tt` | `dukcapil123` | Tegal Timur | TPDK Kec. Tegal Timur |
| petugas | `petugas_ts` | `dukcapil123` | Tegal Selatan | TPDK Kec. Tegal Selatan |
| petugas | `petugas_mg` | `dukcapil123` | Margadana | TPDK Kec. Margadana |
