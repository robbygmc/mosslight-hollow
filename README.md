# Mosslight Hollow

[![make.fun](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/robbygmc/mosslight-hollow/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/robbygmc/mosslight-hollow/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)

A tiny top-down survival game. You wake in a mossy hollow with nothing but your
hands. By day you gather wood, stone, fiber and berries, hunt rabbits, and
build a camp — a fire to cook at and keep the dark back, palisade walls, spike
traps, a workbench for a spear, a tent to mend in. By night the wolves come out
of the treeline and test whatever you built. Hunger never stops ticking down.
Survive as many days as you can.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any static
file server). No network, no build step.

- **WASD / arrows** — move · **mouse** — aim · **click / Space** — gather & fight
- **Shift** — sprint · **Q** — eat · **C** — cook raw meat at a campfire
- **B** — build menu (campfire, palisade, spike trap, workbench, tent, stone
  axe, spear); **1–7** choose, **F** or click places
- **P** — pause · **M** — mute · **Enter** — start / restart

Health, hunger and stamina are always on screen, along with a six-slot
inventory, a day/night dial, a minimap and a quest line that walks you from
your first armful of wood to holding the firelight against the pack. Wolves
circle a lit camp and dart in when you stray from the fire, bite through
palisades, and take damage from spike traps. All art and sound are generated
in code — canvas 2D drawing and a WebAudio synth, no assets, no libraries.

## Layout

- `game/` — the playable game (`game/src/main.js` for the world, rules and
  rendering; `game/src/audio.js` for the synth soundscape)
- `screenshots/` — real renders of the game
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the output
  directory and writes `dossier.json`
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## License

MIT — see `LICENSE`.
