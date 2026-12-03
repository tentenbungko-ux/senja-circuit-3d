# Senja Circuit 3D

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/tentenbungko-ux/senja-circuit-3d/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/tentenbungko-ux/senja-circuit-3d/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A 3D chase-camera sunset racer built with three.js for the
[make.fun](https://make.fun/bounty/best-racing-game-20261202-2000) **best-racing-game-20261202-2000** bounty
("Make the best racing game").

Race 3 laps around a flowing coastal circuit at sunset — one long main
straight, a hairpin, S-curves and a sweeping final corner — against three
AI rivals (Kirana, Bimo, Sinta). Start last on the grid and fight through
the field. Corners reward braking early: hold full throttle through the
hairpin and the car pushes wide onto the gravel.

## Play

Open `game/index.html` in a browser (serve the `game/` folder over HTTP,
e.g. `python3 -m http.server` inside `game/`, then open
http://localhost:8000). No build step, no network requests at runtime —
three.js r170 is vendored at `game/vendor/three.module.min.js`.

- **Drive:** Arrow keys or WASD (Up/W = throttle, Down/S = brake,
  Left/Right or A/D = steer)
- **Start / restart:** Enter or click START RACE, R to restart
- **Camera:** C toggles chase / far view
- **Sound:** M or the Sound button (WebAudio synth only, no audio files)

## What is in the game

- **Track** (`game/src/track.js`) — closed CatmullRom loop, 1,646 m:
  long main straight, sweeping Turn 1, flowing north side, S-curves,
  one hairpin, sweeping final corner. Constant 16 m width, no segment
  ever touches another (min. 81 m separation between non-adjacent parts).
  Red/white curbs, barriers, checkered start line and gantry.
- **Environment** — sunset sky dome with low sun, fog, sand, sea plane,
  palm trees, beach umbrellas, rocks and bushes.
- **Cars** (`game/src/car.js`) — low-poly box-built racers with
  distinct colours and numbers; arcade physics with drift, off-track
  slowdown and corner understeer.
- **Rivals** (`game/src/ai.js`) — racing-line AI with corner slowdown
  and rubber-banding, each with its own pace and line.
- **Camera** (`game/src/camera.js`) — chase cam with speed FOV kick
  (62° → 76°), frame-rate-independent smoothing, title orbit.
- **HUD** (`game/src/hud.js`) — lap counter, position, race/best/last
  times, speed, minimap with live car dots, countdown lights, results.
- **FX / audio** (`game/src/fx.js`, `game/src/audio.js`) — skid marks,
  drift sparks, engine hum, skid noise, beeps, lap chime, fanfare —
  all synthesized in code.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with
the vendored make.fun library:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`. three.js is vendored under its own MIT license
(`game/vendor/three.module.min.js`, three.js r170).
