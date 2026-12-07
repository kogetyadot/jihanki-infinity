# Final Verification & Visual Scorecard Evidence (`pass-5` UX Overhaul) — 自販機インフィニティ (JIHANKI INFINITY)

## 1. Radical UX Overhaul & Mobile Layout Fixes (`pass-4` -> `pass-5`)

- **Minute-1 Decluttered Onboarding (`getOnboardingStep`)**:
  - Starts cleanly with **3 bottom dock buttons** (`補充する`, `売上を回収`, `強化する`), auto-closing service door after restocking (`doorAutoCloseTimer`), hidden `扉開`, progressive gating for `極冷ブースト` (`feverUnlocked`), `拠点` tab (`expansionUnlocked`), `全体マップ` & switcher (`multiUnlocked`), `ERA` progress bar, and drink-slot swapping.
  - Sequential 3-step guide (`STEP 1/3` -> `STEP 2/3` -> `STEP 3/3`) replaces dense technical telemetry; upgrading drawer removes filter-chip clutter, organizes into 3 clean tabs (`強化`, `拠点`, `記録`), hides future Era spoilers cleanly, and translates all stats & upgrades into plain Japanese (`所持金`, `売上ペース`, `売れる速さ ×...`, `入る本数 +...本`, `仕入 ¥XX`/`無料`, `コイン箱`).
- **`pass-5` Critic Defect Resolutions (5 / 5 Fixed)**:
  1. **Mobile Network Map HUD Overlap**: Hid `guideBtn`/`goalBtn` whenever `viewMode === 'map'` and moved `.jh-map-banner` into the `.jh-hud-top` flow grid on `<= 680px` mobile.
  2. **Mobile Dock Subtitle Clipping**: Implemented responsive `.jh-label-full` / `.jh-label-short` sub-row spans (`2500/7560`, `140/214 無料`, `空`, `0%`, `改造・拠点`) and tightened mobile dock sizing for zero horizontal truncation at `390px`.
  3. **Mobile Top-Left Cash Wrapping & Era 5 Marquee Clearance**: Enforced single-line nowrap `.jh-led-cash-row` (`¥3500.0億`) and compacted top HUD row spacing so `JIHANKI ∞ QUANTUM` stays unobstructed.
  4. **Multiplier Decimal Formatting (`formatMultiplier`)**: Exported dedicated multiplier formatter preserving 1–2 decimal places for `< 10000` multipliers (`手動補充 ×1.6`, site `売れやすさ ×2.4`, `初代1号機ボーナス`).
  5. **NPC & Open-Door Clearance + Mobile Door Framing**: Enforced open-door swing clearance and 2-pass `0.72m` pairwise NPC separation (`LivingWorld.ts`, running even at `dt === 0`), and tuned portrait camera framing (`CameraRig.ts`) so open door + cabinet + front customer fit cleanly inside `390x844`.

## 2. Build, Unit Test & Automated Verification Summary (`pass-5`)

- **Vitest Economy & Progression Suite (`pnpm test`)**: **8 / 8 PASSED** (`269ms` test duration)
  - Verified starter economy (`cash: 440, stock: 12, uncollectedCash: 150`), onboarding progression & progressive feature unlocks, sales/restock/collect/Fever/Golden Can loop, anti-softlock emergency free crate (`stock=0 & cash=0 -> +8`), Machine #1 (`1号機「あけぼの角」`) persistent rename/slot-swap/Era 5 `cosmic` + all-8-mod retrofit, Save/Load JSON roundtrip + partial-save recovery + offline calculation (`15s` min, `8h` cap), full 5-Era walk (`Era 1: 1s -> Era 2: 41s -> Era 3: 158s -> Era 4: 360s -> Era 5: 509s -> ¥1兆達成: 537s`, 8 sites, `¥638.11兆/s` final rate, `¥643.27兆` cumulative), and all 8 deterministic presets (`era5-cosmic = ¥2.35兆/s`).
- **Production Build (`pnpm build`)**: `tsc --noEmit && vite build` — **PASSED** (`0` TS errors, `dist/index.html` + `dist/assets/index-CvA17g24.js` `828.69 kB` / gzip `219.43 kB`, `dist/assets/index-BqdZy1Ae.css` `29.45 kB`).
- **Manifest Canvas Inspection (`pass-5`)**: `node scripts/inspect-threejs-canvas.mjs --manifest artifacts/evidence.json --url http://127.0.0.1:4177/` — **14 / 14 PASSED** (`0` console errors, `0` page errors, `budget=ok` across all 14 captures).
- **Evidence Integrity Check**: `python3 scripts/check_evidence.py --manifest artifacts/evidence.json .` — **22 / 22 ok** (all 14 `pass-5` screenshots + 8 generated AI media assets).
- **Automated Playwright E2E Playtest (`PLAYTEST_URL=http://127.0.0.1:4177/ pnpm run test:e2e`)**: **ALL E2E PLAYTEST CHECKS PASSED!** (`0` console/page/HTTP errors):
  1. All 8 generated AI assets verified HTTP `200`.
  2. Minute-1 uncluttered 3-button dock & `STEP 1/3` verified.
  3. `STEP 1 -> 2 -> 3` onboarding & door auto-close verified.
  4. Curated spoiler-free Era 1 drawer & onboarding completion verified.
  5. Progressive Expansion, Network Map & Machine #1 return verified.
  6. Fever & Golden Lucky Can interactions verified.
  7. Anti-softlock emergency crate verified (`rescued stock=8`).
  8. Save persistence & offline progress report verified.
  9. BGM/SE toggles & Milestone celebration modal verified.
  10. Mobile `390x844` layout & touch target checks passed across 6 states (single-line cash readout `<= 28px`, zero dock sub-row horizontal clipping, zero map banner overlap).

## 3. Generated AI Asset Inventory

| Role | Generator / Model | Output Path | Size & Format |
| --- | --- | --- | --- |
| Daylight Tokyo sky panorama | Gemini Nano Banana 2.1 (`gen_asset.py` + Pillow) | `public/assets/textures/sky_day_tokyo.jpg` | `1024x512` JPEG (`97,738 B`) |
| Cosmic orbital sky panorama | Gemini Nano Banana 2.1 (`gen_asset.py` + Pillow) | `public/assets/textures/sky_cosmic_orbit.jpg` | `1024x512` JPEG (`105,887 B`) |
| Seamless street asphalt | Gemini Nano Banana 2.1 (`gen_asset.py` + Pillow) | `public/assets/textures/asphalt_street.jpg` | `512x512` JPEG (`65,377 B`) |
| Seamless sidewalk pavers | Gemini Nano Banana 2.1 (`gen_asset.py` + Pillow) | `public/assets/textures/sidewalk_tiles.jpg` | `512x512` JPEG (`63,943 B`) |
| Beverage ad poster sheet (4-quadrant UV) | Gemini Nano Banana 2.1 (`gen_asset.py` + Pillow) | `public/assets/textures/vending_posters.jpg` | `1024x512` JPEG (`160,738 B`) |
| Era 1–3 City-Pop Rhodes BGM | Lyria 3.5 (`gen_asset.py music`) | `public/assets/audio/bgm_street.mp3` | 192kbps Stereo MP3 (`4,190,704 B`) |
| Era 4–5 Cosmic Lounge BGM | Lyria 3.5 (`gen_asset.py music`) | `public/assets/audio/bgm_cosmic.mp3` | 192kbps Stereo MP3 (`4,203,243 B`) |
| Grand Milestone Celebration Movie | Gemini Omni 1.2 Flash (`gen_asset.py video`) | `public/assets/video/milestone_cosmic.mp4` | ISO MP4 v2 (`7,919,672 B`) |

*(All SFX — door latch, ascending restock clack, iconic `ガコン!` vend drop, IC chime, cascading yen coins, upgrade chord, Era fanfare, Fever fizz, Golden Can chime — are synthesized polyphony-throttled via Web Audio API with zero external runtime dependency and an automatic procedural BGM fallback if MP3 decode is blocked.)*

## 4. Measured Canvas & Renderer Diagnostics (`pass-5`, SwiftShader CPU WebGL noted)

| Capture | Viewport | Entropy (bits) | Edge Density | Contrast | Dominant Share | Render Budget Status |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `desktop/title` | `1280x720` | `5.78` | `0.319` | `173.0` | `0.106` | `budget=ok` |
| `desktop/machine-early` | `1280x720` | `6.05` | `0.377` | `178.0` | `0.119` | `budget=ok` |
| `desktop/door-open-restock` | `1280x720` | `6.36` | `0.375` | `211.2` | `0.079` | `budget=ok` |
| `desktop/network-map` | `1280x720` | `4.02` | `0.222` | `187.1` | `0.352` | `budget=ok` |
| `desktop/era5-cosmic` | `1280x720` | `6.85` | `0.417` | `220.6` | `0.074` | `budget=ok` |
| `desktop/machine1-retrofitted` | `1280x720` | `6.60` | `0.455` | `209.2` | `0.124` | `budget=ok` |
| `desktop/upgrade-drawer` | `1280x720` | `5.42` | `0.400` | `229.3` | `0.110` | `budget=ok` |
| `desktop/milestone-clear` | `1280x720` | `5.27` | `0.335` | `226.8` | `0.175` | `budget=ok` |
| `mobile/title` | `390x844` | `6.13` | `0.370` | `193.9` | `0.104` | `budget=ok` |
| `mobile/machine-early` | `390x844` | `6.16` | `0.392` | `190.4` | `0.107` | `budget=ok` |
| `mobile/door-open-restock` | `390x844` | `6.37` | `0.429` | `211.3` | `0.069` | `budget=ok` |
| `mobile/network-map` | `390x844` | `5.06` | `0.357` | `216.9` | `0.213` | `budget=ok` |
| `mobile/era5-cosmic` | `390x844` | `7.41` | `0.553` | `224.7` | `0.039` | `budget=ok` |
| `mobile/upgrade-drawer` | `390x844` | `5.15` | `0.427` | `229.4` | `0.166` | `budget=ok` |

*(Across all 14 `artifacts/pass-5/*.json` reports: Desktop `68–101` draw calls (`<= 300`), `9,494–26,266` triangles, `17–22` textures; Mobile `55–74` draw calls (`<= 150`), `9,494–25,384` triangles, `15–20` textures; `0` console/page errors.)*

## 5. Independent Critic 10-Category Visual & UX Scorecard (`pass-5`)

| Category | `pass-5` Score (0–3) | Assessment |
| --- | :---: | --- |
| 1. Art Direction | **2.5** | Cohesive miniature Japanese diorama + tactile enamel/LED hardware UI (`#f6f1e7` / `#0c131f`). |
| 2. Hero Readability | **2.4** | Crisp machine silhouettes, readable signage (`JIHANKI ∞ QUANTUM`, `つめた〜い`/`あたたか〜い`), open-door coils, and Era 1–5 progression. |
| 3. Backdrop & Environment | **2.2** | Distinct Alley (`喫茶・たばこ`), Station (`北口改札`), Network Map, and Cosmic backdrops. |
| 4. Materials & Surface Detail | **2.2** | Procedural drink labels, patterned pavement, transparent coin hopper, and starry void. |
| 5. Lighting & Contrast | **2.5** | Strong hero-background separation, glowing shelves, and high-contrast LED HUD wells across day/dusk/cosmic scenes. |
| 6. Silhouette & Prop Craft | **2.3** | Clean props (mirror, lantern, trash bin, bicycles, delivery crate, golden can, cosmic rings); all NPC/door clipping resolved. |
| 7. Camera & Composition | **2.4** | Balanced desktop & mobile framing across title, early, open-door, map, and Era 5 views. |
| 8. UI Cohesion & Tactility | **2.5** | Tactile 3D-styled pushbuttons with embedded gauges, clean 3-tab drawer, plain Japanese copy, `手動補充 ×1.6` fixed, zero clipping/overlap. |
| 9. Game Feel / Visual Feedback | **2.5** | Visible hopper coins, progress gauges, `買える！` affordability banner, floating world prompts, and milestone reward modal. |
| 10. Mobile & Performance Discipline | **2.5** | `55–101` draw calls, `<= 26.3k` tris, `0` errors across all 14 JSON captures, and clean `390x844` responsive fit. |
| **Overall Average** | **2.40 / 3.0** | **PASS** (Min score `2.2 >= 2.0`, avg `2.40 >= 2.30`, `0` P0/P1 automatic failures). |

## 6. Unverified / Environment-Constrained Items (Honest Disclosure)
- **Hardware GPU Frame Rate**: This headless Linux VM has no hardware GPU (`/dev/dri` absent); all WebGL tests ran via SwiftShader CPU rendering (`gpu=SOFTWARE(fps-invalid)`). Draw calls (`<= 74` mobile, `<= 101` desktop), triangle counts (`<= 26.3k`), texture counts (`<= 22`), and layout checks are verified, while real mobile/desktop GPU frame-time measurements remain unverified here.
- **Perceptual Audio & Touch Ergonomics**: Web Audio API graph initialization, MP3 HTTP `200` delivery, `<video>` media source validity, BGM/SE mute toggle state changes, and `>= 44px` touch target dimensions are verified in headless Chromium, while subjective speaker listening quality and physical touchscreen drag feel on iOS/Android hardware require manual testing on device.
