# Final Verification & Visual Scorecard Evidence (`pass-3`) — 自販機インフィニティ (JIHANKI INFINITY)

## 1. Build, Unit Test & Automated Verification Summary

- **Vitest Economy & Progression Suite (`pnpm test`)**: **7 / 7 PASSED**
  - Verified initial sales/restock/collect/Fever/Golden Can loop, anti-softlock emergency free crate (`stock=0 & cash=0 -> +8`), Machine #1 (`1号機「あけぼの角」`) persistent rename/slot-swap/Era 5 `cosmic` + all-8-mod retrofit, Save/Load JSON roundtrip + partial-save recovery + offline calculation (`15s` min, `8h` cap), full simulated 5-Era walk (`Era 1: 1s -> Era 2: 41s -> Era 3: 166s -> Era 4: 369s -> Era 5: 523s -> ¥1兆達成: 553s`, 8 sites, `¥4.47兆/s`), all 8 deterministic presets (`era5-cosmic = ¥2.35兆/s`), and visual event throttling (`<= 4/s`).
- **Production Build (`pnpm build`)**: `tsc --noEmit && vite build` — **PASSED** (`0` TS errors, relative `base: './'`, `dist/index.html` + `dist/assets/` cleanly bundled).
- **Manifest Canvas Inspection (`pass-3`)**: `node scripts/inspect-threejs-canvas.mjs --manifest artifacts/evidence.json --url http://127.0.0.1:4173 --seed 42` — **14 / 14 PASSED** (`0` console errors, `0` page errors, `14/14` `withinBudget: true`).
- **Evidence Integrity Check**: `python3 scripts/check_evidence.py . --manifest artifacts/evidence.json` — **22 / 22 PASSED** (all 14 screenshots + 8 AI media files verified on disk).
- **Automated Playwright E2E Playtest (`GAME_URL=http://127.0.0.1:4199 pnpm run test:e2e`)**: **PASSED** (`0` console/page/HTTP errors):
  1. All 8 generated AI assets (5 textures, 2 BGM MP3s, 1 milestone MP4) verified HTTP `200`.
  2. Title screen authored SVG logo + `営業スタート` transition to active 3D view.
  3. Real press-and-hold restock (door opens, stock `12 -> 18`) -> real customer sales -> real coin collection (`cash` rises, hopper empties).
  4. Physical 3D mod install (`ledCanopy`, mod count & revenue/sec rise), custom machine rename, Site #2 unlock, 3D Network Map toggle, and return to Machine #1 (`1号機`) confirming preserved name, mods, and direct operability.
  5. Active Fever activation + Golden Lucky Can tap windfall (`cash` jumps).
  6. Anti-softlock emergency crate test (`cash=0, stock=0, uncollected=0 -> stock=8`).
  7. Save/reload persistence + simulated 1h offline progress report modal (`つづきから営業`).
  8. BGM/SE mute toggles, Milestone celebration modal `<video>` check, and Mobile `390x844` layout audit (`scrollWidth <= innerWidth`, bottom dock buttons `>= 44px` tall across 6 presets).

## 2. Generated AI Asset Inventory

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

## 3. Measured Canvas & Renderer Diagnostics (`pass-3`, SwiftShader CPU WebGL noted)

| Capture | Viewport | Entropy (bits) | Edge Density | Contrast | Dominant Share | Calls / Tri / Geo / Tex | Budget Status |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `desktop/title` | `1280x720` | `5.78` | `0.319` | `173.0` | `0.100` | `74 / 20.9k / 88 / 17` | `budget=ok` |
| `desktop/machine-early` | `1280x720` | `6.31` | `0.416` | `207.8` | `0.110` | `75 / 21.1k / 90 / 18` | `budget=ok` |
| `desktop/door-open-restock` | `1280x720` | `6.43` | `0.393` | `210.5` | `0.082` | `72 / 21.3k / 90 / 18` | `budget=ok` |
| `desktop/network-map` | `1280x720` | `4.11` | `0.234` | `196.0` | `0.349` | `68 / 9.5k / 88 / 17` | `budget=ok` |
| `desktop/era5-cosmic` | `1280x720` | `6.91` | `0.419` | `220.2` | `0.069` | `74 / 25.4k / 127 / 21` | `budget=ok` |
| `desktop/machine1-retrofitted` | `1280x720` | `6.64` | `0.458` | `212.8` | `0.112` | `100 / 26.2k / 152 / 22` | `budget=ok` |
| `desktop/upgrade-drawer` | `1280x720` | `5.33` | `0.384` | `230.4` | `0.133` | `70 / 23.3k / 141 / 21` | `budget=ok` |
| `desktop/milestone-clear` | `1280x720` | `5.26` | `0.334` | `226.8` | `0.178` | `72 / 24.8k / 135 / 21` | `budget=ok` |
| `mobile/title` | `390x844` | `6.11` | `0.374` | `193.3` | `0.100` | `70 / 20.7k / 83 / 15` | `budget=ok` |
| `mobile/machine-early` | `390x844` | `6.40` | `0.459` | `215.8` | `0.080` | `63 / 19.7k / 85 / 16` | `budget=ok` |
| `mobile/door-open-restock` | `390x844` | `6.42` | `0.466` | `214.5` | `0.132` | `57 / 19.8k / 85 / 16` | `budget=ok` |
| `mobile/network-map` | `390x844` | `5.35` | `0.404` | `215.7` | `0.193` | `68 / 9.5k / 88 / 15` | `budget=ok` |
| `mobile/era5-cosmic` | `390x844` | `7.15` | `0.507` | `221.5` | `0.046` | `74 / 25.4k / 127 / 20` | `budget=ok` |
| `mobile/upgrade-drawer` | `390x844` | `5.04` | `0.440` | `230.4` | `0.156` | `55 / 21.5k / 130 / 20` | `budget=ok` |

## 4. Independent Critic 10-Category Visual Scorecard (`pass-1` -> `pass-2` -> `pass-3`)

| Category | `pass-1` | `pass-2` | `pass-3` | Evidence (`pass-3`) |
| --- | :---: | :---: | :---: | --- |
| 1. Art direction | 1.0 | 2.0 | **2.0** | Unified Japanese street-to-cosmos identity (`JIHANKI ∞ QUANTUM`, rear cosmic halos, twilight Network Map, enamel/LED hardware UI). |
| 2. Hero / player | 1.0 | 2.0 | **3.0** | Articulated 5-tier machine with corner trims, `12/12` showcase drinks, framed coin hopper + 3D coins, wide-open door with spiral coils, cooling fan, dual-row cans & engineered inner door liner (`artifacts/pass-3/desktop-door-open-restock.png`, `artifacts/pass-3/desktop-machine1-retrofitted.png`). |
| 3. Obstacles / constraints | 1.0 | 2.0 | **2.0** | Empty spiral coil slots, coin hopper fill cues, and darkened locked vs glowing unlocked Network Map nodes telegraph progression bottlenecks cleanly. |
| 4. Rewards / interactables | 1.0 | 2.0 | **2.0** | Non-overlapping `回収` coin badge, unclipped mobile `黄金缶` tap target, open-door rack access, and separated tappable 2D Network Map site pins (`artifacts/pass-3/mobile-network-map.png`). |
| 5. World / environment | 1.0 | 2.0 | **2.0** | Human-scaled `12x8` sidewalk tiles, lit dark skyline removing horizon gaps, complete parked commuter bicycles at `station`, pole hazard stripes & mirror, `nexus` hex shrine dais, and radial map ocean. |
| 6. Materials / textures | 1.0 | 2.0 | **2.0** | Seamless Gemini textures, single-era quadrant poster UV, framed cyan hopper glass, dark cryo cooling unit in Era 4–5, and 16-drink 4x4 atlas. |
| 7. Lighting / render | 1.0 | 2.0 | **2.0** | Instant-snap `LightingRig` (`ACESFilmic`, `RoomEnvironment` IBL, directional shadows, sky shader horizon fix, cyan cabinet interior LEDs). |
| 8. VFX / motion | 1.0 | 2.0 | **2.0** | Instanced pedestrians clear of Kei-Van (`stopX = 2.72`), Kenji refill runner, 3 sky drones in-frame, flying restock/vend drinks, and map route couriers. |
| 9. UI / HUD | 2.0 | 3.0 | **3.0** | Zero truncated `目標:` text across all 14 captures, clean Title clearance, full 4-slot `upgrade-drawer` framing, separated mobile map pins, and accurate `milestone-clear` stats (`¥1.25兆 / 152.0万本 / 8 / 8`). |
| 10. Performance evidence | 2.0 | 3.0 | **3.0** | `14/14` `withinBudget: true` (`55–74` mobile calls vs `150` limit, `68–100` desktop calls vs `300` limit, `0/0` errors). |
| **Average** | **1.20** | **2.20** | **2.30** | **Premium Quality Confirmed (`>= 2.3` avg, every category `>= 2.0`, 6/6 Game-Likeness Gate PASS, 0 Automatic Failures).** |

## 5. Unverified / Environment-Constrained Items (Honest Disclosure)
- **Hardware GPU Frame Rate**: This headless Linux VM has no hardware GPU (`/dev/dri` absent); all WebGL tests ran via SwiftShader CPU rendering (`gpu=SOFTWARE(fps-invalid)`). Draw calls (`<= 74` mobile, `<= 100` desktop), triangle counts (`<= 26.2k`), texture counts (`<= 22`), and layout checks are verified, while real mobile/desktop GPU frame-time measurements remain unverified here.
- **Perceptual Audio & Touch Ergonomics**: Web Audio API graph initialization, MP3 HTTP `200` delivery, `<video>` media source validity, BGM/SE mute toggle state changes, and `>= 44px` touch target dimensions are verified in headless Chromium, while subjective speaker listening quality and physical touchscreen drag feel on iOS/Android hardware require manual testing on device.
