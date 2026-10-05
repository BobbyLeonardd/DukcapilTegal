# Dukcapil Remotion Promo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a 90-second, 1920x1080, silent Remotion promo video for SIM Antrean Adminduk — Disdukcapil Kota Tegal, combining motion graphics with real dashboard screenshots.

**Architecture:** A standalone Remotion project at `video/` (its own npm package, independent of the root monorepo). One root composition `DukcapilPromo` (2700 frames @ 30fps) sequences seven scene components with `<Sequence>`. Shared visual language lives in `src/theme.ts` and reusable `src/components/*`. Dashboard screenshots are captured once by a Playwright script into `video/assets/screenshots/`.

**Tech Stack:** Remotion 4, React 19, TypeScript, Vite (via Remotion CLI), @fontsource fonts, Playwright (screenshot capture, uses the system Google Chrome via `channel: 'chrome'`).

**Spec:** `docs/superpowers/specs/2026-10-05-dukcapil-remotion-promo-design.md`

## Global Constraints

- Aspect 16:9, 1920x1080, 30 fps, total 2700 frames. Composition id `DukcapilPromo`.
- No audio. No voice-over. No subtitles.
- Copy on screen is Indonesian (user-facing); code, file names, comments stay English.
- Animation must be frame-driven and deterministic — no `Date.now()`, no `Math.random()` without `random()` from Remotion.
- `video/` is a separate npm package; it must not modify root/backend/bot/dashboard dependencies.
- NEVER touch: `backend/.env`, `wa-bot/.env`, `backend/data/dukcapil.db`, `backend/uploads/`, `wa-bot/auth/`.
- Render output path: `video/out/dukcapil-promo.mp4` (git-ignored).
- Node 18+ (environment has Node 22).

## Review Focus

Most likely failure modes a person will hit, pinned by tests in the owning task:

1. **Missing/renamed screenshot asset** → scene must show a labeled placeholder and still render, not throw. (Task 5)
2. **Total duration drift** as scenes are tweaked → final render must stay within 85–95 s. (Tasks 1, 7)
3. **Font not loaded** (offline render) → must fall back to a readable system sans, no invisible text. (Tasks 1, 7)
4. **Capture script run while services are down / login fails** → script must exit non-zero with a clear message, not write blank PNGs. (Task 4)
5. **Projector legibility** → body text at 1080p must be >= 24px and contrast against its background must be strong; verified by still-frame inspection. (Tasks 2, 6, 7)

---

### Task 1: Scaffold Remotion project, theme, and fixed 7-scene timeline

**Files:**
- Create: `video/package.json`
- Create: `video/tsconfig.json`
- Create: `video/remotion.config.ts`
- Create: `video/.gitignore`
- Create: `video/src/index.ts`
- Create: `video/src/theme.ts`
- Create: `video/src/Root.tsx`
- Create: `video/src/scenes/01-BrandOpen.tsx`
- Create: `video/src/scenes/02-Problem.tsx`
- Create: `video/src/scenes/03-BotFlow.tsx`
- Create: `video/src/scenes/04-ResidentFlow.tsx`
- Create: `video/src/scenes/05-Dashboard.tsx`
- Create: `video/src/scenes/06-Features.tsx`
- Create: `video/src/scenes/07-Closing.tsx`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `theme` object from `src/theme.ts`: `{ colors: Record<string,string>, font: { sans: string; mono: string }, scenePadding: number }` where `colors` contains exactly the token names from the spec (`background`, `foreground`, `primary`, `secondary`, `accent`, `muted`, `mutedFg`, `border`, `statusWaiting`, `statusValid`, `statusProcess`, `statusDone`, `statusInvalid`).
  - Every scene component is a default-exported React component taking no props.
  - Scene durations (frames), fixed and reused by later tasks: `SCENES = [{id:'BrandOpen',from:0,duration:180}, {id:'Problem',from:180,duration:300}, {id:'BotFlow',from:480,duration:300}, {id:'ResidentFlow',from:780,duration:600}, {id:'Dashboard',from:1380,duration:600}, {id:'Features',from:1980,duration:480}, {id:'Closing',from:2460,duration:240}]` exported from `src/Root.tsx`.

- [ ] **Step 1: Create `video/package.json`**

```json
{
  "name": "dukcapil-promo-video",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "studio": "remotion studio",
    "render": "remotion render DukcapilPromo out/dukcapil-promo.mp4",
    "still": "remotion still",
    "capture": "node scripts/capture-screenshots.mjs"
  },
  "dependencies": {
    "@fontsource/atkinson-hyperlegible": "^5.1.0",
    "@fontsource/jetbrains-mono": "^5.1.0",
    "@fontsource/plus-jakarta-sans": "^5.1.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "remotion": "^4.0.0"
  },
  "devDependencies": {
    "@remotion/cli": "^4.0.0",
    "@types/react": "^19.0.0",
    "playwright": "^1.49.0",
    "typescript": "^5.6.0"
  }
}
```

- [ ] **Step 2: Create config files**

`video/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noEmit": true,
    "lib": ["ES2020", "DOM"]
  },
  "include": ["src", "remotion.config.ts"]
}
```

`video/remotion.config.ts`:
```ts
import { Config } from "@remotion/cli/config";
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
```

`video/.gitignore`:
```
node_modules
out
```

- [ ] **Step 3: Create `video/src/theme.ts`**

```ts
export const theme = {
  colors: {
    background: "#F8FAFC",
    foreground: "#020617",
    primary: "#0F172A",
    secondary: "#334155",
    accent: "#0369A1",
    muted: "#F1F5F9",
    mutedFg: "#475569",
    border: "#E2E8F0",
    statusWaiting: "#B45309",
    statusValid: "#047857",
    statusProcess: "#1D4ED8",
    statusDone: "#334155",
    statusInvalid: "#B91C1C",
  },
  font: {
    sans: "'Atkinson Hyperlegible', 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace",
  },
  scenePadding: 96,
} as const;
```

- [ ] **Step 4: Create `video/src/index.ts`**

```ts
import { registerRoot } from "remotion";
import { Root } from "./Root";
registerRoot(Root);
```

- [ ] **Step 5: Create `video/src/Root.tsx` with the fixed timeline and font imports**

Import the @fontsource CSS files here so fonts load deterministically offline:
```tsx
import { Composition } from "remotion";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/jetbrains-mono/400.css";
import { BrandOpen } from "./scenes/01-BrandOpen";
import { Problem } from "./scenes/02-Problem";
import { BotFlow } from "./scenes/03-BotFlow";
import { ResidentFlow } from "./scenes/04-ResidentFlow";
import { Dashboard } from "./scenes/05-Dashboard";
import { Features } from "./scenes/06-Features";
import { Closing } from "./scenes/07-Closing";

export const SCENES = [
  { id: "BrandOpen", from: 0, duration: 180, Component: BrandOpen },
  { id: "Problem", from: 180, duration: 300, Component: Problem },
  { id: "BotFlow", from: 480, duration: 300, Component: BotFlow },
  { id: "ResidentFlow", from: 780, duration: 600, Component: ResidentFlow },
  { id: "Dashboard", from: 1380, duration: 600, Component: Dashboard },
  { id: "Features", from: 1980, duration: 480, Component: Features },
  { id: "Closing", from: 2460, duration: 240, Component: Closing },
] as const;

const TOTAL = SCENES.reduce((sum, s) => sum + s.duration, 0);

export const Root = () => (
  <>
    <Composition
      id="DukcapilPromo"
      component={Promo}
      durationInFrames={TOTAL}
      fps={30}
      width={1920}
      height={1080}
    />
  </>
);

const Promo = () => {
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {SCENES.map((s) => {
        const C = s.Component;
        return (
          <Sequence key={s.id} from={s.from} durationInFrames={s.duration}>
            <C />
          </Sequence>
        );
      })}
    </div>
  );
};
```
(Add `import { Sequence } from "remotion";` to the imports.)

- [ ] **Step 6: Create the seven placeholder scenes**

Each scene file exports a named component rendering its name centered on the theme background, e.g. `video/src/scenes/01-BrandOpen.tsx`:
```tsx
import { AbsoluteFill } from "remotion";
import { theme } from "../theme";
export const BrandOpen = () => (
  <AbsoluteFill style={{ background: theme.colors.background, color: theme.colors.primary,
    fontFamily: theme.font.sans, alignItems: "center", justifyContent: "center", fontSize: 64 }}>
    BrandOpen
  </AbsoluteFill>
);
```
Repeat for `Problem`, `BotFlow`, `ResidentFlow`, `Dashboard`, `Features`, `Closing` (file `02-Problem.tsx` exports `Problem`, and so on).

- [ ] **Step 7: Install dependencies**

Run: `cd video && npm install`
Expected: exits 0, `node_modules` created.

- [ ] **Step 8: Verify the composition renders a still at the scene-1 midpoint**

Run: `cd video && npx remotion still DukcapilPromo out/check-frame-90.png --frame=90`
Expected: exits 0, `out/check-frame-90.png` exists and is 1920x1080.

- [ ] **Step 9: Verify total duration is 2700 frames**

Run: `cd video && npx remotion compositions`
Expected: output lists `DukcapilPromo` with duration `2700` and size `1920x1080`.

- [ ] **Step 10: Commit** (skip if `video/` is not in a git repo)

```bash
git add video
git commit -m "feat(video): scaffold remotion promo project and 7-scene timeline"
```

---

### Task 2: Shared components + scenes 1 (BrandOpen) and 2 (Problem)

**Files:**
- Create: `video/src/components/SceneFrame.tsx`
- Create: `video/src/components/AnimatedText.tsx`
- Modify: `video/src/scenes/01-BrandOpen.tsx`
- Modify: `video/src/scenes/02-Problem.tsx`

**Interfaces:**
- Consumes: `theme` from Task 1.
- Produces:
  - `SceneFrame({ children, background? }: { children: React.ReactNode; background?: string })` — full-bleed wrapper that applies `theme.scenePadding` and a background color (default `theme.colors.background`).
  - `AnimatedText({ text, delay?, fontSize, color?, weight?, align? }: { text: string; delay?: number; fontSize: number; color?: string; weight?: number; align?: "left" | "center" })` — reveals its text word-by-word using `spring()`; default `delay` 0, `color` `theme.colors.foreground`, `weight` 700.

- [ ] **Step 1: Create `SceneFrame`** in `video/src/components/SceneFrame.tsx`

Compromise (per Review Focus 5): the wrapper guarantees the 96px safe area so copy never hugs the frame edge.

- [ ] **Step 2: Create `AnimatedText`** using `useCurrentFrame()`, `spring({ frame: frame - delay, fps, config: { damping: 200 } })`, splitting `text` on spaces and staggering each word by `index * 3` frames, mapping progress to `opacity` and `translateY(20 -> 0)`.

- [ ] **Step 3: Build `BrandOpen`** (`0–180`) — centered masthead "Pemerintah Kota Tegal" (small, muted), "Disdukcapil" (large, primary), title "SIM Antrean Adminduk" (accent + underline animating in). Use `AnimatedText` with delays 0/20/45.

- [ ] **Step 4: Build `Problem`** (`180–480`) — heading "Antrean Manual, Berkas Menumpuk" plus three muted pain points, and a simple SVG motif of stacked papers/queue that animates up.

- [ ] **Step 5: Verify stills**

Run: `cd video && npx remotion still DukcapilPromo out/check-s1.png --frame=90 && npx remotion still DukcapilPromo out/check-s2.png --frame=330`
Expected: both exit 0; visually inspect that text is visible, no clipping, heading legible.

- [ ] **Step 6: Commit**

```bash
git add video/src/components video/src/scenes/01-BrandOpen.tsx video/src/scenes/02-Problem.tsx
git commit -m "feat(video): shared scene components, brand open and problem scenes"
```

---

### Task 3: Scenes 3 (BotFlow) and 4 (ResidentFlow)

**Files:**
- Create: `video/src/components/ChatBubble.tsx`
- Create: `video/src/components/FlowStep.tsx`
- Modify: `video/src/scenes/03-BotFlow.tsx`
- Modify: `video/src/scenes/04-ResidentFlow.tsx`

**Interfaces:**
- Consumes: `theme`, `SceneFrame`, `AnimatedText`.
- Produces:
  - `ChatBubble({ side: "in" | "out"; text: string; at: number })` — WhatsApp-style bubble that appears at frame `at` inside the scene.
  - `FlowStep({ label: string; index: number; total: number; active: boolean })` — one node of the horizontal resident-flow diagram.

- [ ] **Step 1: Create `ChatBubble`** — green (`#075E54`/`#DCF8C6`) incoming/outgoing look, tail optional, `spring` pop-in at `at`.

- [ ] **Step 2: Create `FlowStep`** — rounded card with a connector line to the next; `active` animates border/among accent.

- [ ] **Step 3: Build `BotFlow`** (`480–780`) — a phone frame on the left with `ChatBubble` sequence: `HALO` → welcome → "Pilih Layanan" → pick "KTP-el Baru". Caption on the right.

- [ ] **Step 4: Build `ResidentFlow`** (`780–1380`) — six `FlowStep`s revealed progressively (`kecamatan → kategori → sub-layanan → NIK → upload → nomor antrean`), arrows animating along.

- [ ] **Step 5: Verify stills**

Run: `cd video && npx remotion still DukcapilPromo out/check-s3.png --frame=630 && npx remotion still DukcapilPromo out/check-s4.png --frame=1080`
Expected: exit 0; flow nodes non-overlapping, labels inside their cards.

- [ ] **Step 6: Commit**

```bash
git add video/src/components/ChatBubble.tsx video/src/components/FlowStep.tsx video/src/scenes/03-BotFlow.tsx video/src/scenes/04-ResidentFlow.tsx
git commit -m "feat(video): bot flow and resident flow scenes"
```

---

### Task 4: Playwright screenshot capture pipeline

**Files:**
- Create: `video/scripts/capture-screenshots.mjs`
- Create: `video/assets/screenshots/.gitkeep`

**Interfaces:**
- Consumes: running backend (`BACKEND_PORT`, default 3001) and built/served dashboard; credentials from the spec (`superadmin` / `dukcapil123`).
- Produces: PNG files in `video/assets/screenshots/` named `ringkasan.png`, `antrean.png`, `detail.png`, `arsip.png`, `pengaturan.png`, each 1440x900.

- [ ] **Step 1: Write the capture script**

Behavior: launch Chromium with `chromium.launch({ channel: "chrome", headless: true })` (uses the system Google Chrome, already installed), viewport 1440x900, `BASE_URL` from `process.env.BASE_URL ?? "http://localhost:3001"`. Log in via the login form, navigate to each page (React Router paths under the SPA), `waitForLoadState("networkidle")`, `page.screenshot({ fullPage: true })` into the output dir. On any error (connection refused, login failure), print the failing step and `process.exit(1)` — do not write partial/blank files (Review Focus 4).

- [ ] **Step 2: Ensure a running target**

Run (from repo root, separate terminal): `npm run dev:backend` and `npm run dev:web`, then `npm run seed:demo`.
Expected: dashboard reachable at `http://localhost:3000` (dev) — capture script uses `BASE_URL=http://localhost:3000`.

- [ ] **Step 3: Run the capture**

Run: `cd video && BASE_URL=http://localhost:3000 npm run capture`
Expected: exit 0 and all five PNGs present. Verify: `ls video/assets/screenshots`.

- [ ] **Step 4: Verify dimensions**

Run: `cd video && node -e "const{execSync}=require('child_process')"` is not needed — inspect via any image tool; confirm each PNG is 1440x900 (width 1440).
Expected: five PNGs, correct size, non-blank.

- [ ] **Step 5: Commit**

```bash
git add video/scripts video/assets/screenshots
git commit -m "feat(video): playwright screenshot capture pipeline"
```

---

### Task 5: Scene 5 (Dashboard) with screenshots, device frame, and callouts

**Files:**
- Create: `video/src/components/DeviceFrame.tsx`
- Create: `video/src/components/Callout.tsx`
- Modify: `video/src/scenes/05-Dashboard.tsx`

**Interfaces:**
- Consumes: `theme`, `SceneFrame`, `AnimatedText`, and PNGs from Task 4.
- Produces:
  - `DeviceFrame({ src: string; label?: string })` — renders an image inside a browser-chrome frame; if the image fails to load, renders a bordered placeholder with the `label` text (Review Focus 1).
  - `Callout({ text: string; at: number; x: number; y: number })` — an accent label + dot that fades in at frame `at`.

- [ ] **Step 1: Create `DeviceFrame`** using Remotion `Img` (`import { Img } from "remotion"`) and local `staticFile()` paths.

- [ ] **Step 2: Create `Callout`** with `spring` fade/slide.

- [ ] **Step 3: Build `Dashboard`** (`1380–1980`) — sequence: `ringkasan.png` in frame with heading "Dashboard Petugas", then cross-fade to `antrean.png` with callouts ("Verifikasi berkas", "Tandai selesai"), then `detail.png` with a "Notifikasi WA otomatis" callout. If screenshots are absent, the placeholders must still render and the still must succeed (Review Focus 1).

- [ ] **Step 4: Verify still (with assets present)**

Run: `cd video && npx remotion still DukcapilPromo out/check-s5.png --frame=1680`
Expected: exit 0; screenshot visible inside frame, at least one callout readable.

- [ ] **Step 5: Verify graceful degradation (placeholders)**

Run (temporarily rename the assets dir, then restore): `cd video && mv assets/screenshots assets/screenshots.bak && npx remotion still DukcapilPromo out/check-s5-missing.png --frame=1680; mv assets/screenshots.bak assets/screenshots`
Expected: still command exits 0 and renders placeholder frames, not an error.

- [ ] **Step 6: Commit**

```bash
git add video/src/components/DeviceFrame.tsx video/src/components/Callout.tsx video/src/scenes/05-Dashboard.tsx
git commit -m "feat(video): dashboard scene with screenshots and callouts"
```

---

### Task 6: Scenes 6 (Features) and 7 (Closing)

**Files:**
- Create: `video/src/components/FeatureCard.tsx`
- Modify: `video/src/scenes/06-Features.tsx`
- Modify: `video/src/scenes/07-Closing.tsx`

**Interfaces:**
- Consumes: `theme`, `SceneFrame`, `AnimatedText`.
- Produces: `FeatureCard({ icon: React.ReactNode; title: string; body: string; at: number })`.

- [ ] **Step 1: Create `FeatureCard`** — bordered card, accent icon slot, title + short body, pop-in at `at`.

- [ ] **Step 2: Build `Features`** (`1980–2460`) — 2x2 grid of cards: "Notifikasi WhatsApp Otomatis", "Laporan Terjadwal", "Rating Warga 1–5", "4 Kecamatan, 1 Sistem". Stagger reveal every 12 frames.

- [ ] **Step 3: Build `Closing`** (`2460–2700`) — logo mark + "Disdukcapil Kota Tegal" + tagline "Antrean Adminduk, kini lewat WhatsApp" + "Mal Pelayanan Publik Alaya Sewagati".

- [ ] **Step 4: Verify stills**

Run: `cd video && npx remotion still DukcapilPromo out/check-s6.png --frame=2220 && npx remotion still DukcapilPromo out/check-s7.png --frame=2580`
Expected: exit 0; all four cards readable, no text overflow beyond cards.

- [ ] **Step 5: Commit**

```bash
git add video/src/components/FeatureCard.tsx video/src/scenes/06-Features.tsx video/src/scenes/07-Closing.tsx
git commit -m "feat(video): features and closing scenes"
```

---

### Task 7: Full render and QA

**Files:**
- Modify: `video/package.json` (only if a render-settings tweak is required)
- Create: `video/README.md`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: `video/out/dukcapil-promo.mp4`.

- [ ] **Step 1: Full render**

Run: `cd video && npm run render`
Expected: exits 0; `out/dukcapil-promo.mp4` created.

- [ ] **Step 2: Verify duration, resolution, playability**

Run: `cd video && npx remotion ffprobe out/dukcapil-promo.mp4 2>/dev/null || ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration -of default=nw=1 out/dukcapil-promo.mp4`
Expected: width 1920, height 1080, duration between 85 and 95 s (Review Focus 2).

- [ ] **Step 3: Spot-check frames across every scene**

Run stills at frames 90, 330, 630, 1080, 1680, 2220, 2580 into `out/qa/`.
Expected: every still shows its intended scene, legible text (>=24px body), strong contrast (Review Focus 5).

- [ ] **Step 4: Write `video/README.md`**

Document: install, `npm run studio` (preview), `npm run capture` (needs a running dashboard + `BASE_URL`), `npm run render`, scene timeline table, and the NEVER-touch boundaries. English.

- [ ] **Step 5: Confirm offline font fallback** (Review Focus 3)

Mentally/temporarily verify that removing `@fontsource` imports still renders readable system-sans text (do not commit the removal).
Expected: text remains visible and readable.

- [ ] **Step 6: Commit**

```bash
git add video
git commit -m "feat(video): full render pipeline, README, QA"
```

---

## Self-Review

- **Spec coverage:** format/timeline (Task 1), all 7 scenes (Tasks 2,3,5,6), screenshot pipeline (Task 4), theme tokens (Task 1), error handling for missing assets (Task 5 Step 5, Review Focus 1), font fallback (Task 7 Step 5), verification (Task 7). Out-of-scope items (audio, TTS, Lambda) deliberately absent. Covered.
- **Type consistency:** `theme.colors` keys, `SCENES` shape, and component prop names are defined once in Task 1/Task 2 and reused verbatim in later tasks. Scene export names match imports in `Root.tsx`.
- **Review Focus coverage:** 1 → Task 5 Step 5; 2 → Tasks 1 Step 9 & 7 Step 2; 3 → Task 7 Step 5; 4 → Task 4 Step 1; 5 → Tasks 2/6/7 still inspections.
- **Proportion:** plan describes decisions (names, signatures, frames, commands); scene bodies are intentionally left to the implementer guided by the ui-ux-pro-max skill.
