# Mosslight Hollow

[![make.fun](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/robbygmc/mosslight-hollow/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/robbygmc/mosslight-hollow/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200)

A tiny top-down survival game. You wake in a mossy hollow with nothing but your
hands. By day you gather wood, stone, fiber and berries, hunt rabbits and deer,
and build a camp — a fire to cook at and keep the dark back, palisade walls,
spike traps, lantern posts that push back the night, berry gardens that ripen
through the day, a workbench for a spear, a tent to mend in. By night the
wolves come out of the treeline and test whatever you built — and from the
second night their alpha comes with them, bigger and bolder than the pack.
Hunger never stops ticking down. Survive as many days as you can.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any static
file server). No network, no build step.

- **WASD / arrows** — move · **mouse** — aim · **click / Space** — gather & fight
- **Shift** — sprint · **Q** — eat · **C** — cook raw meat at a campfire
- **B** — build menu (campfire, palisade, spike trap, lantern post, berry
  garden, workbench, tent, stone axe, spear); **1–9** choose, **F** or click
  places. Swing at a ripe garden to harvest its berries.
- **P** — pause · **M** — mute · **Enter** — start / restart

Health, hunger and stamina are always on screen, along with a six-slot
inventory, a day/night dial with a countdown to nightfall, a minimap, a camp
comfort score and a quest line that walks you from your first armful of wood
to lighting the whole camp against the pack. Wolves circle a lit camp and
dart in when you stray from the fire, bite through palisades, and take damage
from spike traps; the alpha shrugs off knockback and bites harder, but drops
three meat. Deer graze by day and bolt at the first sign of trouble — two
meat if you can catch one. The hollow lives around you: birds cross the sky,
leaves drift down, fireflies wake at dusk, and the pond sparkles with lily
pads. All art and sound are generated in code — canvas 2D drawing and a
WebAudio synth, no assets, no libraries.

## Layout

- `game/` — the playable game (`game/src/main.js` for the world, rules and
  rendering; `game/src/audio.js` for the synth soundscape)
- `screenshots/` — real renders of the game
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the output
  directory and writes `dossier.json`
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## License

MIT — see `LICENSE`.
