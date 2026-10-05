# Design — Dukcapil Remotion Promo Video

Date: 2026-10-05
Status: Draft for review
Path: architectural

## Overview

A ~90-second Remotion promo video for **SIM Antrean Adminduk — Disdukcapil Kota Tegal**,
used as an opener for presentations to the dinas (IT consultation / internship defense).

The video is pure motion graphics with real dashboard screenshots as b-roll. It is
silent; narration or backing music is added live during the presentation.

## Audience & Purpose

- **Primary audience:** Disdukcapil Kota Tegal officials (IT consultation, internship review panel).
- **Goal:** In 90 seconds, communicate the problem (manual queueing), the solution
  (WhatsApp bot + dashboard), the resident flow, the petugas dashboard, and the
  differentiating features.
- **Success:** A viewer understands the system's value and workflow without a live demo.

## Format

| Property | Value |
|---|---|
| Aspect ratio | 16:9 |
| Resolution | 1920 x 1080 |
| Frame rate | 30 fps |
| Duration | 2700 frames (90.0 s) |
| Audio | none |
| Composition ID | `DukcapilPromo` |
| Output | `video/out/dukcapil-promo.mp4` |

Assumptions (correctable): no voice-over, no subtitles, single continuous composition.

## Storyboard

| # | Frames | Time | Scene | Content |
|---|--------|------|-------|---------|
| 1 | 0–180 | 0.0–6.0s | Brand open | Disdukcapil Kota Tegal masthead + title "SIM Antrean Adminduk"; navy motion reveal |
| 2 | 180–480 | 6.0–16.0s | Problem | Animated queue/stacked-files motif; copy on manual queueing pain |
| 3 | 480–780 | 16.0–26.0s | Solution: WA Bot | Animated WhatsApp chat mockup: `HALO` → menu → select service |
| 4 | 780–1380 | 26.0–46.0s | Resident flow | Animated flow diagram: kecamatan → kategori → sub-layanan → NIK → upload → queue number |
| 5 | 1380–1980 | 46.0–66.0s | Petugas dashboard | Real screenshots with callouts: verify, process, selesai → automatic WA notification |
| 6 | 1980–2460 | 66.0–82.0s | Key features | Grid of 4 cards: auto WA notification, scheduled reports, resident rating, 4-kecamatan multi-tenant |
| 7 | 2460–2700 | 82.0–90.0s | Closing | Logo + tagline + Mal Pelayanan Publik |

Scene boundaries are hard cuts by default; transitions use short overlap only where it
aids comprehension. Exact frame counts may shift within ±1s during implementation as long
as total stays within 85–95 s.

## Architecture

Single Remotion project at `video/`, co-located inside the `dukcapil` repo but a
**separate npm package** (its own `package.json`) so it does not affect the existing
monorepo install.

- One root composition `DukcapilPromo` (2700 frames).
- Scenes are independent React components sequenced with Remotion `<Sequence>`.
- A shared theme module mirrors the dashboard design tokens; no Tailwind in Remotion.
- Screenshots are captured once into `assets/screenshots/` and imported as static assets.

```
video/
├── package.json
├── tsconfig.json
├── remotion.config.ts
├── src/
│   ├── index.ts               # registerRoot
│   ├── Root.tsx               # <Composition id="DukcapilPromo" ...>
│   ├── theme.ts               # colors, fonts, spacing, radii
│   ├── components/
│   │   ├── SceneFrame.tsx     # safe-area + background wrapper
│   │   ├── AnimatedText.tsx   # word/line reveal
│   │   ├── Card.tsx
│   │   ├── DeviceFrame.tsx    # browser chrome for screenshots
│   │   └── Callout.tsx        # labeled pointer on screenshots
│   └── scenes/
│       ├── 01-BrandOpen.tsx
│       ├── 02-Problem.tsx
│       ├── 03-BotFlow.tsx
│       ├── 04-ResidentFlow.tsx
│       ├── 05-Dashboard.tsx
│       ├── 06-Features.tsx
│       └── 07-Closing.tsx
├── assets/
│   ├── screenshots/           # captured PNGs
│   └── fonts/                 # Atkinson Hyperlegible, Plus Jakarta Sans, JetBrains Mono
└── out/                       # rendered mp4 (git-ignored)
```

## Design Tokens (from `web-dashboard/src/index.css`)

```
--background   #F8FAFC
--foreground   #020617
--primary      #0F172A
--secondary    #334155
--accent       #0369A1
--muted        #F1F5F9
--muted-fg     #475569
--border       #E2E8F0
status-waiting #B45309
status-valid   #047857
status-process #1D4ED8
status-done    #334155
status-invalid #B91C1C
```

Fonts: `Atkinson Hyperlegible` / `Plus Jakarta Sans` (sans), `JetBrains Mono` (mono).
Screenshots are displayed inside a neutral browser frame; copy is Indonesian
(user-facing), consistent with dashboard conventions. Code/identifiers stay English.

## Screenshot Capture Pipeline

Prerequisite for scene 5 (and any screenshot scene). Separate from Remotion authoring.

1. Start backend + web locally; run `npm run seed:demo` to populate realistic data.
2. Automated browser (Playwright, already used by the project) logs in as `superadmin`.
3. Capture full-page screenshots at 1440x900:
   - Ringkasan Operasional (dashboard)
   - Antrean dan Verifikasi
   - Detail tiket (a SELESAI ticket)
   - Arsip dan Riwayat
   - Pengaturan (laporan otomatis)
4. Save as PNG into `video/assets/screenshots/`.
5. Capture script lives at `video/scripts/capture-screenshots.mjs`.

Boundaries respected: never modify `.env`, `backend/data/dukcapil.db` (except via the
existing `seed:demo` script), `backend/uploads/`, or `wa-bot/auth/`.

## Error Handling & Robustness

- Missing screenshot asset → scene renders a labeled placeholder frame (build does not crash).
- Fonts loaded from local `assets/fonts/` via `@remotion/fonts` (`loadFont`) so rendering
  is fully offline and deterministic; fall back to system sans if a file is missing.
- Deterministic animation only (frame-driven, no `Date.now()` randomness) so renders are reproducible.

## Verification

- `npx remotion studio` opens; every scene inspected at several frame offsets.
- `npx remotion render DukcapilPromo out/dukcapil-promo.mp4` completes.
- Rendered file checks: duration ≈ 90 s, 1920x1080, playable.
- Screenshot capture script runs headless and writes all expected files.
- Visual QA via ui-ux-pro-max guidelines (contrast, hierarchy, legibility on projector).

## Out of Scope

- Voice-over, subtitles, licensed music.
- Multi-language variants.
- Remotion Lambda / cloud rendering (local render only).
- Changes to the existing backend, bot, dashboard, or deploy configs.
- Recreating the full dashboard as live React (screenshots are used instead).
