# Mumbai Local: 2D Side-View Train Simulator

An unofficial, original-art 2D side-view suburban train simulator built with **TypeScript**, **PixiJS v8 (WebGL)**, and **Vite**. Configured for direct deployment to **GitHub Pages**.

> **Unofficial Fan Simulator:** Contains no official logos, real adverts, or copyrighted audio. Unverified real-world measurements in `/data` remain `null` with `verify: true` alongside clearly labelled `gameplay_*` placeholders.

## Stage 1: Drive (Implemented — v0.1 through v0.5)

- **Strict Side-View World (`48 px = 1 m`):** One consistent scale across coaches, doors, barred windows, platforms, OHE wires, signals, and commuters.
- **Playable Route:** Western Line Stage 1 — **Churchgate ↔ Mumbai Central** (both **Down** and **Up** directions, all 5 stations playable end-to-end: Churchgate, Marine Lines, Charni Road, Grant Road, Mumbai Central).
- **12-Car Modular EMU Rake:** Offscreen-baked coach shells (cream & royal purple/maroon original livery), class plates (`L`, `I`, `II`, `V`), transparent recessed barred windows & wide open doorways showing interior swaying riders, articulated bogies, rotating wheels synced to real travel, suspension bounce over `13 m` rail joints, pantographs contacting `25 kV AC` catenary wires with sparks in monsoon, destination LED boards, and cab headlights.
- **Realistic Longitudinal Physics:** Fixed-timestep (`60 Hz`) simulation with dynamic passenger mass, tractive effort curve (constant torque → constant power hyperbola), electro-pneumatic brake cylinder build-up/release lag, thermal fade, wet-rail adhesion (`clear` / `monsoon` / `fog`), Davis rolling + aero resistance, gradients, curves, jerk calculation, and rider sway pendulum.
- **Four-Aspect Automatic Block Signalling + AI Train Ahead:** Dynamic `Green`, `Double Yellow`, `Single Yellow`, and `Red` signals driven by block occupancy, Automatic Train Protection (ATP) warnings & braking intervention, and strict SPAD termination (passing a Red signal ends the run with rating `0`).
- **300–400+ Pooled Commuters:** 40 modular baked side-profile variants (drawn from 200+ combinations) with 8-frame walk cycles, door-position clustering, boarding choreography, interior pole-holding riders swaying with real jerk, and strict viewport frustum culling for smooth 60 fps.
- **Web Audio API Engine:** Synthesized traction motor inverter whine, rhythmic rail-joint `ba-dum`, pneumatic brake hiss, two-tone horn, guard double-bell, ATP chime, and monsoon rain ambience.
- **Journey Report & Rating (Spec §13):** Starts at 80 (capped `0–100`), `+2` perfect stop (`≤ 1 m`), `+1` on-time (`≤ 60 s`), `-3` jerky braking, `-2` off-mark (`1–5 m`), `-10` coaches outside platform, `-15` missed/skipped halt, `-5` overspeed, `0` on SPAD, `1–5` stars, and Career Rank.

## Controls

| Action | Keyboard | On-Screen / Touch |
|---|---|---|
| Power notch up / down | `W` / `S` | Right lever (`−` / `+` or slider) |
| Brake apply / release | `↓` / `↑` | Left lever (`−` / `+` or slider) |
| Emergency brake | `Space` | `Emerg` button |
| Horn | `H` | `Horn` button |
| Acknowledge guard bell | `B` | `Bell` button |
| Pause / Restart / Mute / Telemetry | `P` / `R` / `M` / `F3` | Top-right icons |

## Project Structure

```text
/data       JSON route facts (lines, stations, sections, rakes, services)
/src
  /core     Types, constants, data loaders, scoring, audio, simulation loop
  /physics  Deterministic longitudinal EMU physics engine
  /signalling  4-aspect block signalling, AI train ahead, SPAD & ATP
  /render   Procedural texture baker, pooled crowd system, PixiJS renderer
  /ui       Start menu, cab console HUD, journey report & styles
/tools      Data schema & placeholder integrity validator
/tests      Vitest suites for physics, signalling, scoring, and stop cycles
```

## Local Development

```bash
npm install
npm run dev
```

## Validation & Tests

```bash
npm run check:data   # Validate JSON routes, rake length, signals & verify:true count
npm test             # Run Vitest unit tests
npm run build        # Type-check with tsc and build production bundle to /dist
```

## Deploy to GitHub Pages

This repository includes `.github/workflows/deploy.yml` and Vite `base: './'`.

1. Push to `main` (or `master`) on GitHub.
2. Open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The workflow automatically runs `npm ci`, `npm run check:data`, `npm test`, `npm run build`, and deploys `dist/` to GitHub Pages.

## Unverified Real-World Data (`verify: true`)

Per the specification, the following real-world items are currently `null` with `verify: true` and use clearly labelled `gameplay_*` placeholders:
- Exact station km positions, platform numbers, and official platform lengths
- Footbridge offsets and escalator flags
- Section speed limits, gradients, curve resistance, and exact signal mast positions
- Official EMU mass, tractive effort, and braking specifications
- Official suburban timetable stop timings
