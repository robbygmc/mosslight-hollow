// Mosslight Hollow — a tiny top-down survival game.
//
// You wake in a mossy hollow with nothing but your hands. By day you gather wood, stone,
// fiber and berries, hunt rabbits, and build a camp: a fire to cook at and keep the dark
// back, palisade walls, a workbench for a spear, a tent to mend in. By night the wolves
// come out of the treeline and test whatever you built. Hunger never stops ticking down.
// Survive as many days as you can.
//
// Controls: WASD / arrows move · mouse aims · click or Space gathers and fights ·
// Shift sprints · Q eats · C cooks raw meat at a fire · B opens the build menu ·
// 1-6 choose in the menu · F places · P pauses · M mutes · Enter starts / restarts.
//
// The whole game is this file plus audio.js: canvas 2D, no libraries, no network.

import { initAudio, toggleMute, sfx, updateAmbience } from './audio.js';

// ---------------------------------------------------------------- constants
const VIEW_W = 1280;
const VIEW_H = 720;
const WORLD_W = 2600;
const WORLD_H = 1800;
const DAY_LEN = 160;          // seconds per full day+night cycle
const NIGHT_START = 105;      // cycle second where full night begins
const PLAYER_SPEED = 168;
const SPRINT_SPEED = 238;
const REACH = 62;             // gather / attack reach in pixels

const ITEMS = [
  { id: 'wood',   name: 'Wood',   color: '#a9743f' },
  { id: 'stone',  name: 'Stone',  color: '#9aa3ad' },
  { id: 'fiber',  name: 'Fiber',  color: '#7fae4c' },
  { id: 'berry',  name: 'Berry',  color: '#c94f6d' },
  { id: 'meat',   name: 'Meat',   color: '#d97b6c' },
  { id: 'cooked', name: 'Cooked', color: '#e8a04c' },
];

// Build menu entries: structures are placed in the world, crafts go to the player.
const BUILDS = [
  { id: 'campfire',  name: 'Campfire',   kind: 'build', cost: { wood: 5, stone: 3 },        desc: 'Light, warmth, cooking' },
  { id: 'wall',      name: 'Palisade',   kind: 'build', cost: { wood: 4 },                  desc: 'Blocks wolves' },
  { id: 'spikes',    name: 'Spike trap', kind: 'build', cost: { wood: 3, stone: 2 },        desc: 'Hurts wolves' },
  { id: 'lantern',   name: 'Lantern post', kind: 'build', cost: { wood: 2, fiber: 2 },      desc: 'Pushes back the dark' },
  { id: 'garden',    name: 'Berry garden', kind: 'build', cost: { wood: 4, fiber: 3 },      desc: 'Grows berries over time' },
  { id: 'workbench', name: 'Workbench',  kind: 'build', cost: { wood: 6, stone: 2 },        desc: 'Craft a spear here' },
  { id: 'tent',      name: 'Tent',       kind: 'build', cost: { wood: 8, fiber: 6 },        desc: 'Mend health nearby' },
  { id: 'axe',       name: 'Stone axe',  kind: 'craft', cost: { wood: 3, stone: 2 },        desc: 'Gather twice as fast' },
  { id: 'spear',     name: 'Spear',      kind: 'craft', cost: { wood: 4, stone: 1, fiber: 2 }, desc: 'Stronger hits', needsBench: true },
];

const QUESTS = [
  'Gather 5 wood and 3 stone',
  'Build a campfire before dark',
  'Build a palisade or tent, and eat',
  'Survive the night',
  'Craft a spear at a workbench',
  'Light the camp — place a lantern',
  'Survive — grow your camp',
];

// ---------------------------------------------------------------- helpers
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- state
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const darkCanvas = document.createElement('canvas');
darkCanvas.width = VIEW_W;
darkCanvas.height = VIEW_H;
const darkCtx = darkCanvas.getContext('2d');
const statusEl = document.getElementById('status');

let S = null; // whole game state, rebuilt by reset()

function makeWorld(seed) {
  const rng = mulberry(seed);
  const pond = { x: 2050, y: 420, rx: 300, ry: 170 };
  const inPond = (x, y, pad) => {
    const dx = (x - pond.x) / (pond.rx + pad), dy = (y - pond.y) / (pond.ry + pad);
    return dx * dx + dy * dy < 1;
  };
  const scatter = (n, minGap) => {
    const pts = [];
    let guard = 0;
    while (pts.length < n && guard++ < n * 60) {
      const x = 90 + rng() * (WORLD_W - 180);
      const y = 90 + rng() * (WORLD_H - 180);
      if (inPond(x, y, 30)) continue;
      if (dist(x, y, WORLD_W / 2, WORLD_H / 2) < 150) continue; // keep spawn clearing open
      if (pts.some(p => dist(x, y, p.x, p.y) < minGap)) continue;
      pts.push({ x, y });
    }
    return pts;
  };
  const trees = scatter(105, 92).map(p => ({ kind: 'tree', pine: rng() < 0.38, x: p.x, y: p.y, hp: 5, maxHp: 5, r: 16, scale: 0.85 + rng() * 0.55, regrow: 0, shake: 0 }));
  const rocks = scatter(46, 120).map(p => ({ kind: 'rock', x: p.x, y: p.y, hp: 4, maxHp: 4, r: 15, scale: 0.8 + rng() * 0.6, regrow: 0, shake: 0 }));
  const bushes = scatter(38, 130).map(p => ({ kind: 'bush', x: p.x, y: p.y, hp: 2, maxHp: 2, r: 14, scale: 0.9 + rng() * 0.4, regrow: 0, shake: 0 }));
  const tufts = scatter(60, 80).map(p => ({ kind: 'tuft', x: p.x, y: p.y, hp: 1, maxHp: 1, r: 10, scale: 0.8 + rng() * 0.5, regrow: 0, shake: 0 }));
  const decor = [];
  for (let i = 0; i < 780; i++) {
    decor.push({ x: rng() * WORLD_W, y: rng() * WORLD_H, kind: Math.floor(rng() * 4), s: 0.6 + rng() * 0.9, hue: rng() });
  }
  const patches = [];
  for (let i = 0; i < 110; i++) {
    patches.push({ x: rng() * WORLD_W, y: rng() * WORLD_H, r: 60 + rng() * 160, tone: rng() });
  }
  // fireflies drift over the whole hollow and wake at dusk; lily pads dress the pond
  const fireflies = [];
  for (let i = 0; i < 90; i++) fireflies.push({ x: rng() * WORLD_W, y: rng() * WORLD_H, ph: rng() * 6.28, sp: 0.4 + rng() * 0.9 });
  const lilies = [];
  for (let i = 0; i < 9; i++) {
    const a = rng() * Math.PI * 2, rr = 0.25 + rng() * 0.6;
    lilies.push({ x: pond.x + Math.cos(a) * pond.rx * rr, y: pond.y + Math.sin(a) * pond.ry * rr, s: 0.7 + rng() * 0.7, bloom: rng() < 0.45 });
  }
  return { pond, nodes: [...trees, ...rocks, ...bushes, ...tufts], decor, patches, fireflies, lilies };
}

function reset(seed) {
  const world = makeWorld(seed);
  S = {
    seed, world,
    screen: 'title', // title | play | over
    paused: false,
    time: 0, anim: 0,
    cycleT: 22, day: 1, wasNight: false,
    player: {
      x: WORLD_W / 2, y: WORLD_H / 2, vx: 0, vy: 0, face: 1, aim: 0,
      hp: 100, hunger: 100, stamina: 100, swing: 0, swingCd: 0, hurtT: 0, walk: 0, moving: false,
    },
    inv: { wood: 0, stone: 0, fiber: 0, berry: 0, meat: 0, cooked: 0 },
    tools: { axe: false, spear: false },
    structures: [],
    wolves: [], rabbits: [], deer: [], particles: [], floaters: [], birds: [],
    buildOpen: false, buildSel: 0, ghost: null,
    quest: 0, questFlags: { ate: false, built: false },
    stats: { gathered: 0, kills: 0, built: 0, score: 0 },
    spawnT: 4, rabbitT: 2, banner: null, bannerT: 0,
    cam: { x: WORLD_W / 2 - VIEW_W / 2, y: WORLD_H / 2 - VIEW_H / 2 },
    mouse: { x: VIEW_W / 2 + 120, y: VIEW_H / 2, down: false },
    keys: {},
    msg: '', msgT: 0,
  };
  for (let i = 0; i < 7; i++) spawnRabbit();
  for (let i = 0; i < 3; i++) spawnDeer();
  announce('Day 1 — gather before dark');
}

function announce(text) {
  S.banner = text; S.bannerT = 3.2;
  if (statusEl) statusEl.textContent = text;
}
function say(text) { S.msg = text; S.msgT = 2.6; }

function spawnRabbit() {
  const rng = Math.random;
  S.rabbits.push({
    x: 150 + rng() * (WORLD_W - 300), y: 150 + rng() * (WORLD_H - 300),
    vx: 0, vy: 0, hop: rng() * 6, hopT: rng() * 2, face: 1,
  });
}

function spawnWolf(x, y, alpha) {
  S.wolves.push({
    x, y, vx: 0, vy: 0, hp: alpha ? 95 : 36, maxHp: alpha ? 95 : 36, alpha: !!alpha,
    face: 1, biteCd: 0, hitT: 0, run: Math.random() * 6,
  });
}

function spawnDeer() {
  const rng = Math.random;
  S.deer.push({
    x: 200 + rng() * (WORLD_W - 400), y: 200 + rng() * (WORLD_H - 400),
    vx: 0, vy: 0, graze: rng() * 6, wanderT: rng() * 3, face: 1, hp: 2,
  });
}

function addItem(id, n) {
  S.inv[id] += n;
  S.stats.gathered += n;
}

function burst(x, y, color, n, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random() * 0.7) * speed;
    S.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: life * (0.5 + Math.random() * 0.7), maxLife: life, color, size: size * (0.6 + Math.random() * 0.8) });
  }
}
function floater(x, y, text, color) {
  S.floaters.push({ x, y, text, color: color || '#fff', life: 1.1 });
}

// ---------------------------------------------------------------- daylight
// daylight: 1 at noon, 0 at deep night. phase label follows the cycle clock.
function daylight() {
  const t = S.cycleT;
  if (t < 8) return lerp(0.25, 1, t / 8);              // dawn
  if (t < 88) return 1;                                 // day
  if (t < NIGHT_START) return lerp(1, 0.12, (t - 88) / (NIGHT_START - 88)); // dusk
  if (t < 150) return 0.06;                             // night
  return lerp(0.06, 0.25, (t - 150) / 10);              // first light
}
function phaseName() {
  const t = S.cycleT;
  if (t < 8) return 'Dawn';
  if (t < 88) return 'Day';
  if (t < NIGHT_START) return 'Dusk';
  return 'Night';
}
const isNight = () => S.cycleT >= NIGHT_START && S.cycleT < 150;

function fireLightAt(x, y) {
  let light = 0;
  for (const st of S.structures) {
    if (st.type !== 'campfire' && st.type !== 'lantern') continue;
    const d = dist(x, y, st.x, st.y);
    const radius = st.type === 'campfire' ? 240 : 170;
    light = Math.max(light, clamp(1 - d / radius, 0, 1) * (st.type === 'campfire' ? 1 : 0.8));
  }
  return light;
}
const nearFire = (x, y) => S.structures.some(st => st.type === 'campfire' && dist(x, y, st.x, st.y) < 110);
const nearBench = (x, y) => S.structures.some(st => st.type === 'workbench' && dist(x, y, st.x, st.y) < 120);

// ---------------------------------------------------------------- building
function canAfford(cost) {
  return Object.entries(cost).every(([id, n]) => S.inv[id] >= n);
}
function payCost(cost) {
  for (const [id, n] of Object.entries(cost)) S.inv[id] -= n;
}
function costText(cost) {
  return Object.entries(cost).map(([id, n]) => `${n} ${id}`).join(' · ');
}

function placeStructure(type, x, y, free) {
  const def = BUILDS.find(b => b.id === type);
  if (!def) return false;
  if (!free) {
    if (!canAfford(def.cost)) { sfx.denied(); say(`Need ${costText(def.cost)}`); return false; }
    payCost(def.cost);
  }
  const hp = type === 'wall' ? 70 : type === 'campfire' ? 40 : 50;
  S.structures.push({ type, x, y, hp, maxHp: hp, r: type === 'wall' ? 26 : 22, seed: Math.random() * 10, grow: 0, berries: 0 });
  S.stats.built++;
  if (type === 'wall' || type === 'tent') S.questFlags.built = true;
  burst(x, y, '#c9a86a', 10, 70, 0.5, 3);
  return true;
}

function craft(id, free) {
  const def = BUILDS.find(b => b.id === id);
  if (!def) return false;
  if (id === 'axe' && S.tools.axe) { say('You already have a stone axe'); return false; }
  if (id === 'spear' && S.tools.spear) { say('You already have a spear'); return false; }
  if (def.needsBench && !nearBench(S.player.x, S.player.y) && !free) { sfx.denied(); say('Craft a spear at a workbench'); return false; }
  if (!free) {
    if (!canAfford(def.cost)) { sfx.denied(); say(`Need ${costText(def.cost)}`); return false; }
    payCost(def.cost);
  }
  S.tools[id] = true;
  sfx.craft();
  say(id === 'axe' ? 'Stone axe crafted — gathering is faster' : 'Spear crafted — hits land harder');
  floater(S.player.x, S.player.y - 34, def.name + '!', '#ffd98a');
  return true;
}

function ghostValid(x, y) {
  if (x < 40 || y < 40 || x > WORLD_W - 40 || y > WORLD_H - 40) return false;
  const p = S.world.pond;
  const dx = (x - p.x) / (p.rx + 10), dy = (y - p.y) / (p.ry + 10);
  if (dx * dx + dy * dy < 1) return false;
  if (dist(x, y, S.player.x, S.player.y) < 34) return false;
  for (const st of S.structures) if (dist(x, y, st.x, st.y) < 44) return false;
  for (const nd of S.world.nodes) if (nd.hp > 0 && dist(x, y, nd.x, nd.y) < 34) return false;
  return true;
}

// ---------------------------------------------------------------- actions
function nearestNode() {
  const p = S.player;
  let best = null, bestD = REACH;
  for (const nd of S.world.nodes) {
    if (nd.hp <= 0) continue;
    const d = dist(p.x, p.y, nd.x, nd.y) - nd.r;
    if (d < bestD) { bestD = d; best = nd; }
  }
  return best;
}

function gatherHit() {
  const p = S.player;
  const node = nearestNode();
  // Rabbits and wolves in reach take the swing first.
  for (const rb of S.rabbits) {
    if (dist(p.x, p.y, rb.x, rb.y) < REACH + 6) {
      S.rabbits.splice(S.rabbits.indexOf(rb), 1);
      addItem('meat', 1);
      burst(rb.x, rb.y, '#e8e2d4', 8, 60, 0.4, 3);
      floater(rb.x, rb.y - 18, '+1 Meat', '#ffb59d');
      sfx.hit();
      return;
    }
  }
  // deer are skittish but worth two meat
  for (const dr of S.deer) {
    if (dist(p.x, p.y, dr.x, dr.y) < REACH + 12) {
      dr.hp--;
      const a = Math.atan2(dr.y - p.y, dr.x - p.x);
      dr.x += Math.cos(a) * 22; dr.y += Math.sin(a) * 22;
      burst(dr.x, dr.y, '#d8b98a', 7, 80, 0.35, 3);
      sfx.hit();
      if (dr.hp <= 0) {
        S.deer.splice(S.deer.indexOf(dr), 1);
        addItem('meat', 2);
        burst(dr.x, dr.y, '#e8dcc4', 14, 80, 0.55, 3);
        floater(dr.x, dr.y - 24, 'Deer down · +2 Meat', '#ffe0b8');
      } else floater(dr.x, dr.y - 24, 'Deer startled!', '#ffe0b8');
      return;
    }
  }
  // a ripe berry garden can be harvested with a swing
  for (const st of S.structures) {
    if (st.type === 'garden' && st.berries > 0 && dist(p.x, p.y, st.x, st.y) < REACH + 10) {
      addItem('berry', st.berries);
      floater(st.x, st.y - 26, `+${st.berries} Berry`, '#ffb3c2');
      burst(st.x, st.y - 8, '#c94f6d', 7, 50, 0.4, 2.5);
      st.berries = 0; st.grow = 0;
      sfx.pick();
      return;
    }
  }
  let hitWolf = false;
  for (const w of S.wolves) {
    if (dist(p.x, p.y, w.x, w.y) < REACH + 14) {
      const dmg = S.tools.spear ? 22 : 12;
      w.hp -= dmg; w.hitT = 0.18;
      const a = Math.atan2(w.y - p.y, w.x - p.x);
      w.x += Math.cos(a) * (w.alpha ? 7 : 16); w.y += Math.sin(a) * (w.alpha ? 7 : 16);
      burst(w.x, w.y, '#b8c4ce', 7, 80, 0.35, 3);
      floater(w.x, w.y - 26, `-${dmg}`, '#ffd98a');
      sfx.hit(); hitWolf = true;
      if (w.hp <= 0) {
        S.wolves.splice(S.wolves.indexOf(w), 1);
        S.stats.kills++;
        addItem('meat', w.alpha ? 3 : 1);
        burst(w.x, w.y, '#8fa3b3', 16, 90, 0.6, 3.5);
        floater(w.x, w.y - 20, w.alpha ? 'Alpha down · +3 Meat' : 'Wolf down · +1 Meat', '#cfe8ff');
        if (w.alpha) announce('The alpha wolf falls — the pack scatters');
        sfx.wolfDie();
      }
      break;
    }
  }
  if (hitWolf) return;
  if (!node) { sfx.swing(); return; }
  node.hp--; node.shake = 0.25;
  const yieldN = S.tools.axe && (node.kind === 'tree' || node.kind === 'rock') ? 2 : 1;
  if (node.kind === 'tree') { addItem('wood', yieldN); sfx.chop(); burst(node.x, node.y - 30, '#7fae4c', 6, 70, 0.5, 3); floater(node.x, node.y - 44, `+${yieldN} Wood`, '#e8c98a'); }
  else if (node.kind === 'rock') { addItem('stone', yieldN); sfx.mine(); burst(node.x, node.y - 8, '#c8d2da', 6, 80, 0.4, 2.5); floater(node.x, node.y - 30, `+${yieldN} Stone`, '#dbe7ef'); }
  else if (node.kind === 'bush') { addItem('berry', 1); sfx.pick(); burst(node.x, node.y - 10, '#c94f6d', 5, 50, 0.4, 2.5); floater(node.x, node.y - 28, '+1 Berry', '#ffb3c2'); }
  else { addItem('fiber', 1); sfx.pick(); burst(node.x, node.y - 6, '#a8cc7a', 5, 50, 0.4, 2.5); floater(node.x, node.y - 24, '+1 Fiber', '#cde8a8'); }
  if (node.hp <= 0) {
    node.regrow = node.kind === 'tree' ? 70 : node.kind === 'bush' ? 35 : node.kind === 'rock' ? 80 : 25;
    burst(node.x, node.y, '#9a8a6a', 10, 60, 0.5, 3);
  }
}

function eat() {
  const p = S.player;
  if (p.hunger > 96) { say('You are full'); return; }
  if (S.inv.cooked > 0) { S.inv.cooked--; p.hunger = clamp(p.hunger + 46, 0, 100); p.hp = clamp(p.hp + 6, 0, 100); floater(p.x, p.y - 30, '+46 Hunger', '#ffd98a'); }
  else if (S.inv.berry > 0) { S.inv.berry--; p.hunger = clamp(p.hunger + 18, 0, 100); floater(p.x, p.y - 30, '+18 Hunger', '#ffb3c2'); }
  else if (S.inv.meat > 0) { S.inv.meat--; p.hunger = clamp(p.hunger + 24, 0, 100); floater(p.x, p.y - 30, '+24 Hunger', '#ffb59d'); }
  else { sfx.denied(); say('Nothing to eat — gather berries or hunt'); return; }
  S.questFlags.ate = true;
  sfx.eat();
}

function cook() {
  const p = S.player;
  if (!nearFire(p.x, p.y)) { sfx.denied(); say('Stand by a campfire to cook'); return; }
  if (S.inv.meat <= 0) { sfx.denied(); say('No raw meat to cook'); return; }
  S.inv.meat--; S.inv.cooked++;
  sfx.craft();
  floater(p.x, p.y - 30, 'Cooked meat!', '#ffd98a');
  burst(p.x, p.y - 14, '#ffb35c', 8, 40, 0.5, 2.5);
}

// ---------------------------------------------------------------- update
function blocked(x, y, r, self) {
  if (x < 30 || y < 30 || x > WORLD_W - 30 || y > WORLD_H - 30) return true;
  const pond = S.world.pond;
  const dx = (x - pond.x) / (pond.rx - 6), dy = (y - pond.y) / (pond.ry - 6);
  if (dx * dx + dy * dy < 1) return true;
  for (const nd of S.world.nodes) {
    if ((nd.kind === 'tree' || nd.kind === 'rock') && nd.hp > 0 && dist(x, y, nd.x, nd.y) < nd.r + r - 4) return true;
  }
  for (const st of S.structures) {
    if (st === self) continue;
    if (st.type === 'spikes') continue;
    if (dist(x, y, st.x, st.y) < st.r + r - 6) return true;
  }
  return false;
}

function moveActor(a, vx, vy, dt, r) {
  if (!blocked(a.x + vx * dt, a.y, r)) a.x += vx * dt;
  if (!blocked(a.x, a.y + vy * dt, r)) a.y += vy * dt;
}

function update(dt) {
  S.time += dt; S.anim += dt;
  const p = S.player;

  // day cycle
  const prevCycle = S.cycleT;
  S.cycleT += dt;
  if (S.cycleT >= DAY_LEN) {
    S.cycleT -= DAY_LEN;
    S.day++;
    announce(`Day ${S.day} — you survived the night`);
    sfx.dawn();
  }
  if (prevCycle < NIGHT_START && S.cycleT >= NIGHT_START) { announce(`Night ${S.day} — the wolves are coming`); sfx.dusk(); }
  if (prevCycle < 88 && S.cycleT >= 88) say('Dusk — get to your fire');

  // movement
  const k = S.keys;
  let mx = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0);
  let my = (k['s'] || k['arrowdown'] ? 1 : 0) - (k['w'] || k['arrowup'] ? 1 : 0);
  const len = Math.hypot(mx, my) || 1;
  const sprinting = (k['shift']) && p.stamina > 1 && (mx || my);
  const speed = sprinting ? SPRINT_SPEED : PLAYER_SPEED;
  p.moving = !!(mx || my);
  if (p.moving) {
    moveActor(p, (mx / len) * speed, (my / len) * speed, dt, 12);
    p.walk += dt * (sprinting ? 13 : 9);
    p.face = mx !== 0 ? Math.sign(mx) : p.face;
  }
  p.stamina = clamp(p.stamina + (sprinting ? -26 : 16) * dt, 0, 100);
  const wx = S.cam.x + S.mouse.x, wy = S.cam.y + S.mouse.y;
  p.aim = Math.atan2(wy - p.y, wx - p.x);
  if (Math.cos(p.aim) !== 0) p.face = Math.cos(p.aim) >= 0 ? 1 : -1;

  // swing / gather
  p.swingCd -= dt; p.swing = Math.max(0, p.swing - dt * 3.2); p.hurtT = Math.max(0, p.hurtT - dt);
  if ((S.mouse.down || k[' '] || k['e']) && p.swingCd <= 0 && !S.buildOpen) {
    p.swing = 1; p.swingCd = S.tools.axe ? 0.3 : 0.42;
    gatherHit();
  }

  // hunger and health
  p.hunger = clamp(p.hunger - dt * 0.55, 0, 100);
  if (p.hunger <= 0) p.hp -= dt * 1.6;
  else if (p.hunger > 70 && p.hp < 100) p.hp = clamp(p.hp + dt * 0.7, 0, 100);
  if (S.structures.some(st => st.type === 'tent' && dist(p.x, p.y, st.x, st.y) < 90)) p.hp = clamp(p.hp + dt * 2.2, 0, 100);
  if (p.hp <= 0) { p.hp = 0; S.screen = 'over'; S.stats.score = score(); return; }

  // nodes regrow
  for (const nd of S.world.nodes) {
    nd.shake = Math.max(0, nd.shake - dt);
    if (nd.hp <= 0) { nd.regrow -= dt; if (nd.regrow <= 0) nd.hp = nd.maxHp; }
  }

  // rabbits wander and flee
  S.rabbitT -= dt;
  if (S.rabbitT <= 0 && S.rabbits.length < 9) { spawnRabbit(); S.rabbitT = 6; }
  for (const rb of S.rabbits) {
    rb.hop += dt * 7; rb.hopT -= dt;
    const d = dist(rb.x, rb.y, p.x, p.y);
    if (d < 130) {
      const a = Math.atan2(rb.y - p.y, rb.x - p.x);
      moveActor(rb, Math.cos(a) * 150, Math.sin(a) * 150, dt, 8);
      rb.face = Math.cos(a) >= 0 ? 1 : -1;
    } else if (rb.hopT <= 0) {
      rb.hopT = 1 + Math.random() * 2.5;
      rb.vx = (Math.random() - 0.5) * 60; rb.vy = (Math.random() - 0.5) * 60;
      rb.face = rb.vx >= 0 ? 1 : -1;
    } else moveActor(rb, rb.vx, rb.vy, dt, 8);
  }

  // deer graze by day and bolt from anything that gets close
  if (!isNight() && S.deer.length < 3 && Math.random() < dt * 0.05) spawnDeer();
  for (const dr of S.deer) {
    dr.graze += dt * 3; dr.wanderT -= dt;
    const d = dist(dr.x, dr.y, p.x, p.y);
    const wolfNear = S.wolves.some(w => dist(dr.x, dr.y, w.x, w.y) < 150);
    if (d < 150 || wolfNear) {
      const src = wolfNear ? S.wolves[0] : p;
      const a = Math.atan2(dr.y - src.y, dr.x - src.x);
      moveActor(dr, Math.cos(a) * 205, Math.sin(a) * 205, dt, 11);
      dr.face = Math.cos(a) >= 0 ? 1 : -1;
    } else if (dr.wanderT <= 0) {
      dr.wanderT = 2 + Math.random() * 3;
      dr.vx = (Math.random() - 0.5) * 44; dr.vy = (Math.random() - 0.5) * 44;
      dr.face = dr.vx >= 0 ? 1 : -1;
    } else moveActor(dr, dr.vx, dr.vy, dt, 11);
  }

  // berry gardens ripen through the day
  for (const st of S.structures) {
    if (st.type !== 'garden') continue;
    if (st.berries < 3) {
      st.grow += dt * (daylight() > 0.5 ? 1 : 0.25);
      if (st.grow >= 26) { st.grow = 0; st.berries++; if (dist(p.x, p.y, st.x, st.y) < 320) floater(st.x, st.y - 24, 'Berries ripe', '#ffb3c2'); }
    }
  }

  // ambient life: birds cross the sky by day, leaves drift down
  if (daylight() > 0.5 && Math.random() < dt * 0.08 && S.birds.length < 5) {
    S.birds.push({ x: S.cam.x - 40, y: S.cam.y + 60 + Math.random() * 220, vx: 90 + Math.random() * 60, ph: Math.random() * 6 });
  }
  for (const b of S.birds) { b.x += b.vx * dt; b.ph += dt * 9; }
  S.birds = S.birds.filter(b => b.x < S.cam.x + VIEW_W + 80);
  if (Math.random() < dt * 2.2) {
    S.particles.push({ x: S.cam.x + Math.random() * VIEW_W, y: S.cam.y - 8, vx: 14 + Math.random() * 22, vy: 26 + Math.random() * 20, life: 3.4, maxLife: 3.4, color: Math.random() < 0.5 ? '#7fae4c' : '#a8cc7a', size: 2.6 });
  }

  // wolves: spawn at night, hunt the player, respect firelight a little
  if (isNight()) {
    S.spawnT -= dt;
    const cap = 2 + S.day;
    if (S.spawnT <= 0 && S.wolves.length < cap) {
      S.spawnT = 6 + Math.random() * 4;
      const a = Math.random() * Math.PI * 2;
      const sx = clamp(p.x + Math.cos(a) * 560, 60, WORLD_W - 60);
      const sy = clamp(p.y + Math.sin(a) * 560, 60, WORLD_H - 60);
      const alpha = S.day >= 2 && !S.wolves.some(w => w.alpha) && Math.random() < 0.3;
      spawnWolf(sx, sy, alpha);
      sfx.growl();
      say(alpha ? 'The alpha wolf is here — bigger, meaner' : 'A wolf slips out of the treeline');
    }
  } else if (S.wolves.length && daylight() > 0.6) {
    // dawn: wolves melt away
    for (const w of S.wolves) burst(w.x, w.y, '#8fa3b3', 6, 40, 0.5, 3);
    S.wolves.length = 0;
  }
  for (const w of [...S.wolves]) {
    w.biteCd -= dt; w.hitT = Math.max(0, w.hitT - dt); w.run += dt * 10;
    const d = dist(w.x, w.y, p.x, p.y);
    const light = fireLightAt(w.x, w.y);
    const playerLit = fireLightAt(p.x, p.y) > 0.35;
    // wolves circle a lit camp, darting in when the player strays from the fire
    let tx = p.x, ty = p.y;
    if (playerLit && d < 260 && light > 0.25) {
      const a = Math.atan2(w.y - p.y, w.x - p.x) + 0.9;
      tx = p.x + Math.cos(a) * 200; ty = p.y + Math.sin(a) * 200;
    }
    const a = Math.atan2(ty - w.y, tx - w.x);
    const speed = (w.alpha ? 132 : 118) - light * (w.alpha ? 16 : 34);
    const nx = w.x + Math.cos(a) * speed * dt;
    const ny = w.y + Math.sin(a) * speed * dt;
    // spike traps wound wolves that cross them
    for (const st of S.structures) {
      if (st.type === 'spikes' && dist(nx, ny, st.x, st.y) < 26) {
        w.hp -= dt * 14;
        if (Math.random() < dt * 6) burst(w.x, w.y, '#b8c4ce', 2, 40, 0.3, 2.5);
      }
    }
    if (w.hp <= 0) { S.wolves.splice(S.wolves.indexOf(w), 1); S.stats.kills++; addItem('meat', 1); floater(w.x, w.y - 20, 'Spiked · +1 Meat', '#cfe8ff'); sfx.wolfDie(); continue; }
    if (!blocked(nx, ny, 12)) { w.x = nx; w.y = ny; }
    else {
      // bite whatever blocks the way
      for (const st of S.structures) {
        if (st.type !== 'spikes' && dist(nx, ny, st.x, st.y) < st.r + 14 && w.biteCd <= 0) {
          st.hp -= 5; w.biteCd = 0.9;
          burst(st.x, st.y, '#c9a86a', 4, 50, 0.35, 2.5);
          sfx.hit();
          if (st.hp <= 0) { S.structures.splice(S.structures.indexOf(st), 1); say(`Your ${st.type} was torn down`); }
          break;
        }
      }
    }
    w.face = Math.cos(a) >= 0 ? 1 : -1;
    if (d < 34 && w.biteCd <= 0) {
      w.biteCd = 0.95;
      const bite = w.alpha ? 13 : 8;
      p.hp -= bite; p.hurtT = 0.35;
      burst(p.x, p.y, '#e06a5a', 7, 70, 0.4, 3);
      floater(p.x, p.y - 30, `-${bite}`, '#ff9d8a');
      sfx.hurt();
    }
  }

  // campfire sparks
  for (const st of S.structures) {
    if (st.type === 'campfire' && Math.random() < dt * 9) {
      S.particles.push({ x: st.x + (Math.random() - 0.5) * 14, y: st.y - 8, vx: (Math.random() - 0.5) * 12, vy: -34 - Math.random() * 26, life: 0.7 + Math.random() * 0.6, maxLife: 1.2, color: Math.random() < 0.5 ? '#ffb35c' : '#ffd98a', size: 2 + Math.random() * 1.6 });
    }
  }

  // particles and floaters
  for (const pt of S.particles) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 60 * dt; }
  S.particles = S.particles.filter(pt => pt.life > 0);
  for (const f of S.floaters) { f.life -= dt; f.y -= dt * 26; }
  S.floaters = S.floaters.filter(f => f.life > 0);

  // quest progression
  if (S.quest === 0 && S.stats.gathered >= 8) { S.quest = 1; announce('Quest: build a campfire before dark'); }
  else if (S.quest === 1 && S.structures.some(st => st.type === 'campfire')) { S.quest = 2; announce('Quest: raise a palisade or tent, and eat'); }
  else if (S.quest === 2 && S.questFlags.built && S.questFlags.ate) { S.quest = 3; announce('Quest: survive the night'); }
  else if (S.quest === 3 && S.day >= 2 && !isNight()) { S.quest = 4; announce('Quest: craft a spear at a workbench'); }
  else if (S.quest === 4 && S.tools.spear) { S.quest = 5; announce('Quest: light the camp — place a lantern'); }
  else if (S.quest === 5 && S.structures.some(st => st.type === 'lantern')) { S.quest = 6; announce('Quest: survive — grow your camp'); }

  S.bannerT = Math.max(0, S.bannerT - dt);
  S.msgT = Math.max(0, S.msgT - dt);
  S.stats.score = score();

  // camera
  S.cam.x = clamp(p.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  S.cam.y = clamp(p.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);

  updateAmbience(dt, isNight(), nearFire(p.x, p.y));
}

function campComfort() {
  const kinds = new Set(S.structures.map(st => st.type));
  return kinds.size * 14 + S.structures.length * 3 + (S.tools.spear ? 10 : 0) + (S.tools.axe ? 6 : 0);
}
function score() {
  return (S.day - 1) * 150 + S.stats.gathered * 2 + S.stats.kills * 25 + S.stats.built * 12 + campComfort();
}

// ---------------------------------------------------------------- render
function shadow(x, y, rx) {
  ctx.fillStyle = 'rgba(20,34,22,0.28)';
  ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.36, 0, 0, Math.PI * 2); ctx.fill();
}

function drawGround() {
  const { cam } = S;
  ctx.fillStyle = '#4a7a3d';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  for (const pt of S.world.patches) {
    const x = pt.x - cam.x, y = pt.y - cam.y;
    if (x < -220 || y < -220 || x > VIEW_W + 220 || y > VIEW_H + 220) continue;
    ctx.fillStyle = pt.tone < 0.5 ? 'rgba(63,110,52,0.55)' : 'rgba(96,140,64,0.5)';
    ctx.beginPath(); ctx.ellipse(x, y, pt.r, pt.r * 0.62, pt.tone * 3, 0, Math.PI * 2); ctx.fill();
  }
  // dirt clearing at spawn
  ctx.fillStyle = 'rgba(133,105,70,0.5)';
  ctx.beginPath(); ctx.ellipse(WORLD_W / 2 - cam.x, WORLD_H / 2 - cam.y, 150, 100, 0, 0, Math.PI * 2); ctx.fill();
  // pond
  const pond = S.world.pond;
  const px = pond.x - cam.x, py = pond.y - cam.y;
  ctx.fillStyle = '#c2a878';
  ctx.beginPath(); ctx.ellipse(px, py, pond.rx + 16, pond.ry + 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3d7ea6';
  ctx.beginPath(); ctx.ellipse(px, py, pond.rx, pond.ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(190,225,245,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const rx = pond.rx * (0.35 + i * 0.14), ry = pond.ry * (0.35 + i * 0.14);
    ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, S.anim * 0.2 + i, S.anim * 0.2 + i + 2.2); ctx.stroke();
  }
  // lily pads and sun sparkles on the water
  for (const li of S.world.lilies) {
    const x = li.x - cam.x, y = li.y - cam.y;
    ctx.fillStyle = '#3f7d4a';
    ctx.beginPath(); ctx.arc(x, y, 11 * li.s, 0.5, Math.PI * 2 - 0.5); ctx.lineTo(x, y); ctx.fill();
    if (li.bloom) { ctx.fillStyle = '#f2a8c0'; ctx.beginPath(); ctx.arc(x + 3, y - 2, 3.4 * li.s, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.fillStyle = 'rgba(220,242,255,0.75)';
  for (let i = 0; i < 14; i++) {
    const sx = px + Math.sin(S.anim * 1.3 + i * 2.4) * pond.rx * 0.7;
    const sy = py + Math.cos(S.anim * 0.9 + i * 1.7) * pond.ry * 0.6;
    ctx.fillRect(sx, sy, 3.2, 1.6);
  }
  // decor: grass blades, flowers, pebbles, mushrooms
  for (const d of S.world.decor) {
    const x = d.x - cam.x, y = d.y - cam.y;
    if (x < -20 || y < -20 || x > VIEW_W + 20 || y > VIEW_H + 20) continue;
    if (d.kind === 0) {
      ctx.strokeStyle = 'rgba(52,96,42,0.8)'; ctx.lineWidth = 1.6;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * 3, y); ctx.lineTo(x + i * 4.4, y - 7 * d.s); ctx.stroke(); }
    } else if (d.kind === 1) {
      ctx.fillStyle = d.hue < 0.5 ? '#e8d06a' : '#e8a0b8';
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 3 * d.s, y + Math.sin(a) * 3 * d.s, 2.2 * d.s, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#fff3c9'; ctx.beginPath(); ctx.arc(x, y, 1.8 * d.s, 0, Math.PI * 2); ctx.fill();
    } else if (d.kind === 2) {
      ctx.fillStyle = 'rgba(150,158,164,0.75)';
      ctx.beginPath(); ctx.ellipse(x, y, 4 * d.s, 2.6 * d.s, d.hue * 3, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#e8e0cc'; ctx.fillRect(x - 1.6 * d.s, y - 3 * d.s, 3.2 * d.s, 4 * d.s);
      ctx.fillStyle = '#b8503f'; ctx.beginPath(); ctx.arc(x, y - 3 * d.s, 4.4 * d.s, Math.PI, 0); ctx.fill();
    }
  }
}

function drawNode(nd) {
  const x = nd.x - S.cam.x, y = nd.y - S.cam.y;
  if (x < -90 || y < -110 || x > VIEW_W + 90 || y > VIEW_H + 90) return;
  const shakeX = nd.shake > 0 ? Math.sin(S.anim * 40) * 2.4 * nd.shake * 4 : 0;
  if (nd.kind === 'tree') {
    shadow(x, y + 6, 26 * nd.scale);
    ctx.fillStyle = '#6e4a2c';
    ctx.fillRect(x - 5 * nd.scale + shakeX, y - 22 * nd.scale, 10 * nd.scale, 26 * nd.scale);
    if (nd.hp <= 0) { ctx.fillStyle = '#8a6a44'; ctx.beginPath(); ctx.ellipse(x, y - 20 * nd.scale, 7 * nd.scale, 3 * nd.scale, 0, 0, Math.PI * 2); ctx.fill(); return; }
    const sway = Math.sin(S.anim * 0.9 + nd.x * 0.05) * 1.6;
    if (nd.pine) {
      // layered pine: three dark tiers with a lit edge
      for (let t = 0; t < 3; t++) {
        const w = (30 - t * 7) * nd.scale, ty = y - (18 + t * 17) * nd.scale;
        ctx.fillStyle = t % 2 ? '#28543a' : '#1f4a33';
        ctx.beginPath();
        ctx.moveTo(x - w + sway + shakeX, ty); ctx.lineTo(x + sway + shakeX, ty - 24 * nd.scale); ctx.lineTo(x + w + sway + shakeX, ty);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(126,190,120,0.5)';
        ctx.beginPath();
        ctx.moveTo(x - w * 0.55 + sway + shakeX, ty - 3); ctx.lineTo(x + sway + shakeX, ty - 24 * nd.scale); ctx.lineTo(x + w * 0.2 + sway + shakeX, ty - 3);
        ctx.closePath(); ctx.fill();
      }
      return;
    }
    const blobs = [[0, -52, 30], [-20, -38, 21], [20, -38, 21], [0, -34, 24]];
    for (const [bx, by, br] of blobs) {
      ctx.fillStyle = '#2f6b33';
      ctx.beginPath(); ctx.arc(x + bx * nd.scale + sway + shakeX, y + by * nd.scale, br * nd.scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(112,175,84,0.75)';
      ctx.beginPath(); ctx.arc(x + (bx - 6) * nd.scale + sway + shakeX, y + (by - 7) * nd.scale, br * 0.55 * nd.scale, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#d94f4f';
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + nd.x * 0.01;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * 16 * nd.scale + sway, y - 42 * nd.scale + Math.sin(a) * 10 * nd.scale, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  } else if (nd.kind === 'rock') {
    shadow(x, y + 5, 20 * nd.scale);
    if (nd.hp <= 0) { ctx.fillStyle = '#7c858e'; ctx.beginPath(); ctx.ellipse(x, y, 9 * nd.scale, 5 * nd.scale, 0, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.fillStyle = '#8b959e';
    ctx.beginPath();
    ctx.moveTo(x - 18 * nd.scale + shakeX, y + 4); ctx.lineTo(x - 10 * nd.scale + shakeX, y - 14 * nd.scale);
    ctx.lineTo(x + 4 * nd.scale + shakeX, y - 20 * nd.scale); ctx.lineTo(x + 17 * nd.scale + shakeX, y - 6 * nd.scale);
    ctx.lineTo(x + 15 * nd.scale + shakeX, y + 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#aeb8c1';
    ctx.beginPath(); ctx.moveTo(x - 10 * nd.scale + shakeX, y - 14 * nd.scale); ctx.lineTo(x + 4 * nd.scale + shakeX, y - 20 * nd.scale); ctx.lineTo(x + 8 * nd.scale + shakeX, y - 8 * nd.scale); ctx.lineTo(x - 4 * nd.scale + shakeX, y - 6 * nd.scale); ctx.closePath(); ctx.fill();
  } else if (nd.kind === 'bush') {
    shadow(x, y + 4, 17 * nd.scale);
    ctx.fillStyle = '#35703a';
    for (const [bx, by, br] of [[-9, -6, 11], [9, -6, 11], [0, -13, 13]]) {
      ctx.beginPath(); ctx.arc(x + bx * nd.scale + shakeX, y + by * nd.scale, br * nd.scale, 0, Math.PI * 2); ctx.fill();
    }
    if (nd.hp > 0) {
      ctx.fillStyle = '#d94f6d';
      for (let i = 0; i < 7; i++) {
        const a = i * 2.3 + nd.y * 0.02;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * 11 * nd.scale, y - 9 * nd.scale + Math.sin(a) * 6 * nd.scale, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else {
    ctx.strokeStyle = '#6fae4c'; ctx.lineWidth = 2;
    if (nd.hp > 0) for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 3.4, y); ctx.quadraticCurveTo(x + i * 4.6, y - 9 * nd.scale, x + i * 6.4, y - 15 * nd.scale); ctx.stroke(); }
  }
}

function drawStructure(st) {
  const x = st.x - S.cam.x, y = st.y - S.cam.y;
  if (x < -90 || y < -110 || x > VIEW_W + 90 || y > VIEW_H + 90) return;
  if (st.type === 'campfire') {
    shadow(x, y + 4, 24);
    ctx.fillStyle = '#7c858e';
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 17, y + Math.sin(a) * 9, 4.4, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#6e4a2c'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x - 12, y + 4); ctx.lineTo(x + 12, y - 3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 11, y - 3); ctx.lineTo(x + 11, y + 4); ctx.stroke();
    const fl = 1 + Math.sin(S.anim * 11 + st.seed) * 0.14;
    const flame = (w, h, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - w, y + 2);
      ctx.quadraticCurveTo(x - w * 0.4, y - h * 0.55 * fl, x, y - h * fl);
      ctx.quadraticCurveTo(x + w * 0.4, y - h * 0.55 * fl, x + w, y + 2);
      ctx.quadraticCurveTo(x, y + 7, x - w, y + 2);
      ctx.fill();
    };
    flame(11, 30, '#e8734a'); flame(7.5, 22, '#f5a13c'); flame(4, 14, '#ffd98a');
  } else if (st.type === 'wall') {
    shadow(x, y + 8, 28);
    for (let i = -2; i <= 2; i++) {
      const lx = x + i * 11;
      ctx.fillStyle = i % 2 ? '#8a613c' : '#7a5433';
      ctx.fillRect(lx - 5, y - 30, 10, 38);
      ctx.beginPath(); ctx.moveTo(lx - 5, y - 30); ctx.lineTo(lx, y - 40); ctx.lineTo(lx + 5, y - 30); ctx.fill();
    }
    ctx.strokeStyle = '#5d4023'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 26, y - 18); ctx.lineTo(x + 26, y - 18); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 26, y - 4); ctx.lineTo(x + 26, y - 4); ctx.stroke();
  } else if (st.type === 'spikes') {
    shadow(x, y + 4, 22);
    ctx.fillStyle = '#6e4a2c'; ctx.fillRect(x - 20, y + 2, 40, 6);
    ctx.fillStyle = '#a9743f';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * 6 - 3, y + 3); ctx.lineTo(x + i * 6, y - 12); ctx.lineTo(x + i * 6 + 3, y + 3); ctx.fill();
    }
  } else if (st.type === 'workbench') {
    shadow(x, y + 6, 26);
    ctx.fillStyle = '#7a5433'; ctx.fillRect(x - 24, y - 6, 48, 8);
    ctx.fillStyle = '#5d4023'; ctx.fillRect(x - 21, y + 2, 6, 10); ctx.fillRect(x + 15, y + 2, 6, 10);
    ctx.fillStyle = '#a9743f'; ctx.fillRect(x - 24, y - 12, 48, 6);
    ctx.strokeStyle = '#c8d2da'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(x - 12, y - 14); ctx.lineTo(x - 2, y - 18); ctx.stroke();
    ctx.fillStyle = '#d94f4f'; ctx.beginPath(); ctx.arc(x + 10, y - 15, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8c98a'; ctx.fillRect(x + 14, y - 17, 8, 3);
  } else if (st.type === 'lantern') {
    shadow(x, y + 6, 13);
    ctx.fillStyle = '#5d4023'; ctx.fillRect(x - 2.4, y - 30, 4.8, 36);
    ctx.strokeStyle = '#5d4023'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x, y - 30); ctx.lineTo(x + 10, y - 30); ctx.stroke();
    const glow = 0.75 + Math.sin(S.anim * 7 + st.seed) * 0.25;
    ctx.fillStyle = '#3a3f45'; ctx.fillRect(x + 6, y - 30, 9, 12);
    ctx.fillStyle = `rgba(255,205,110,${glow})`; ctx.fillRect(x + 7.6, y - 28.4, 5.8, 8.8);
    ctx.fillStyle = '#2c3036'; ctx.fillRect(x + 5, y - 32.4, 11, 2.6);
  } else if (st.type === 'garden') {
    shadow(x, y + 6, 26);
    ctx.fillStyle = '#5a4630'; ctx.beginPath(); ctx.ellipse(x, y + 2, 27, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7a5433'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(x, y + 2, 27, 13, 0, 0, Math.PI * 2); ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      const gx = x + i * 10, gy = y - 2 + (i % 2) * 4;
      ctx.strokeStyle = '#4c8a3f'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(gx, gy + 6); ctx.quadraticCurveTo(gx - 3, gy - 4, gx - 5, gy - 9); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx, gy + 6); ctx.quadraticCurveTo(gx + 3, gy - 4, gx + 5, gy - 10); ctx.stroke();
      if (st.berries > 0) { ctx.fillStyle = '#d94f6d'; ctx.beginPath(); ctx.arc(gx, gy - 6, 3, 0, Math.PI * 2); ctx.fill(); }
    }
    if (st.berries > 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - 13, y - 26, 26, 11);
      ctx.fillStyle = '#ffb3c2'; ctx.font = '700 9px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`${st.berries} ripe`, x, y - 17.5);
    }
  } else if (st.type === 'tent') {
    shadow(x, y + 8, 32);
    ctx.fillStyle = '#b8583f';
    ctx.beginPath(); ctx.moveTo(x - 34, y + 8); ctx.lineTo(x, y - 38); ctx.lineTo(x + 34, y + 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9c4a34';
    ctx.beginPath(); ctx.moveTo(x, y - 38); ctx.lineTo(x + 34, y + 8); ctx.lineTo(x + 6, y + 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4a2c1c';
    ctx.beginPath(); ctx.moveTo(x - 9, y + 8); ctx.lineTo(x, y - 14); ctx.lineTo(x + 9, y + 8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#6e4a2c'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(x, y - 38); ctx.lineTo(x, y - 46); ctx.stroke();
    ctx.fillStyle = '#e8d06a'; ctx.beginPath(); ctx.moveTo(x, y - 46); ctx.lineTo(x + 9, y - 43); ctx.lineTo(x, y - 40); ctx.fill();
  }
  if (st.hp < st.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x - 18, y - 50, 36, 5);
    ctx.fillStyle = '#8fd06a'; ctx.fillRect(x - 17, y - 49, 34 * (st.hp / st.maxHp), 3);
  }
}

function drawPlayer() {
  const p = S.player;
  const x = p.x - S.cam.x, y = p.y - S.cam.y;
  shadow(x, y + 14, 15);
  const bob = p.moving ? Math.abs(Math.sin(p.walk)) * 2.4 : Math.sin(S.anim * 2) * 0.7;
  const legSwing = p.moving ? Math.sin(p.walk) * 5 : 0;
  ctx.fillStyle = '#4a3b2c';
  ctx.fillRect(x - 7 + legSwing * 0.4, y + 4 - bob, 5.4, 11);
  ctx.fillRect(x + 2 - legSwing * 0.4, y + 4 - bob, 5.4, 11);
  // cloak body
  ctx.fillStyle = p.hurtT > 0 ? '#e06a5a' : '#3f6d8e';
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 6 - bob); ctx.lineTo(x - 8, y - 12 - bob); ctx.lineTo(x + 8, y - 12 - bob); ctx.lineTo(x + 10, y + 6 - bob);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#35607e'; ctx.fillRect(x - 10, y + 1 - bob, 20, 3.4);
  // head + hood
  ctx.fillStyle = '#f0c8a0';
  ctx.beginPath(); ctx.arc(x, y - 19 - bob, 7.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2f5d7a';
  ctx.beginPath(); ctx.arc(x, y - 21 - bob, 8.2, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillStyle = '#20303c';
  ctx.beginPath(); ctx.arc(x + p.face * 3.4, y - 19 - bob, 1.3, 0, Math.PI * 2); ctx.fill();
  // tool arm: swings toward the aim when gathering or fighting
  const swingA = p.aim + (p.swing > 0 ? Math.sin((1 - p.swing) * Math.PI) * 1.5 - 0.75 : 0.35);
  const hx = x + Math.cos(swingA) * 13, hy = y - 8 - bob + Math.sin(swingA) * 13;
  ctx.strokeStyle = '#f0c8a0'; ctx.lineWidth = 4.4;
  ctx.beginPath(); ctx.moveTo(x + p.face * 7, y - 9 - bob); ctx.lineTo(hx, hy); ctx.stroke();
  if (S.tools.spear) {
    ctx.strokeStyle = '#8a613c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx - Math.cos(swingA) * 8, hy - Math.sin(swingA) * 8); ctx.lineTo(hx + Math.cos(swingA) * 22, hy + Math.sin(swingA) * 22); ctx.stroke();
    ctx.fillStyle = '#c8d2da';
    ctx.beginPath();
    const tx = hx + Math.cos(swingA) * 30, ty = hy + Math.sin(swingA) * 30;
    ctx.moveTo(tx, ty); ctx.lineTo(hx + Math.cos(swingA + 2.6) * 8, hy + Math.sin(swingA + 2.6) * 8); ctx.lineTo(hx + Math.cos(swingA - 2.6) * 8, hy + Math.sin(swingA - 2.6) * 8);
    ctx.fill();
  } else if (S.tools.axe) {
    ctx.strokeStyle = '#8a613c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(swingA) * 14, hy + Math.sin(swingA) * 14); ctx.stroke();
    ctx.fillStyle = '#9aa3ad';
    ctx.beginPath(); ctx.arc(hx + Math.cos(swingA) * 15, hy + Math.sin(swingA) * 15, 5.4, swingA - 1, swingA + 1.4); ctx.fill();
  } else {
    ctx.fillStyle = '#c8d2da';
    ctx.beginPath(); ctx.arc(hx + Math.cos(swingA) * 5, hy + Math.sin(swingA) * 5, 3.6, 0, Math.PI * 2); ctx.fill();
  }
  // highlight the node in reach
  const node = nearestNode();
  if (node && S.screen === 'play') {
    ctx.strokeStyle = 'rgba(255,217,138,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(node.x - S.cam.x, node.y - S.cam.y - 6, node.r + 9 + Math.sin(S.anim * 5) * 1.6, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawDeer(dr) {
  const x = dr.x - S.cam.x, y = dr.y - S.cam.y;
  if (x < -70 || y < -70 || x > VIEW_W + 70 || y > VIEW_H + 70) return;
  shadow(x, y + 12, 20);
  const step = Math.sin(dr.graze * 2.2) * 2.4;
  ctx.save(); ctx.translate(x, y); ctx.scale(dr.face, 1);
  ctx.fillStyle = '#a87c50';
  ctx.fillRect(-13, 3 + step * 0.4, 3.6, 11); ctx.fillRect(9, 3 - step * 0.4, 3.6, 11);
  ctx.fillRect(-7, 3 - step * 0.4, 3.6, 11); ctx.fillRect(15, 3 + step * 0.4, 3.6, 11);
  ctx.beginPath(); ctx.ellipse(0, -3, 20, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c49a68';
  ctx.beginPath(); ctx.ellipse(-2, -4, 13, 6.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2e6d4';
  for (const [sx, sy] of [[-8, -6], [2, -3], [-2, -8]]) { ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, Math.PI * 2); ctx.fill(); }
  // neck + head, dipping to graze
  const dip = Math.max(0, Math.sin(dr.graze * 0.7)) * 6;
  ctx.strokeStyle = '#a87c50'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(16, -6); ctx.lineTo(24, -14 + dip); ctx.stroke();
  ctx.fillStyle = '#b8895a';
  ctx.beginPath(); ctx.arc(26, -15 + dip, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(30, -14 + dip); ctx.lineTo(36, -11 + dip); ctx.lineTo(30, -9 + dip); ctx.fill();
  // antlers
  ctx.strokeStyle = '#e8dcc4'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(24, -19 + dip); ctx.lineTo(21, -27 + dip); ctx.moveTo(22.4, -23 + dip); ctx.lineTo(18, -25 + dip); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(28, -19 + dip); ctx.lineTo(29, -27 + dip); ctx.moveTo(28.6, -23 + dip); ctx.lineTo(33, -26 + dip); ctx.stroke();
  ctx.fillStyle = '#20303c'; ctx.beginPath(); ctx.arc(27.6, -15.6 + dip, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawWolf(w) {
  const x = w.x - S.cam.x, y = w.y - S.cam.y;
  if (x < -90 || y < -90 || x > VIEW_W + 90 || y > VIEW_H + 90) return;
  shadow(x, y + 10, w.alpha ? 27 : 20);
  const run = Math.sin(w.run) * 3.4;
  ctx.save();
  ctx.translate(x, y); ctx.scale(w.face * (w.alpha ? 1.32 : 1), w.alpha ? 1.32 : 1);
  ctx.fillStyle = w.hitT > 0 ? '#93a7b8' : '#5a6672';
  ctx.fillRect(-14, 2 + run * 0.4, 4.4, 9); ctx.fillRect(9, 2 - run * 0.4, 4.4, 9);
  ctx.fillRect(-8, 2 - run * 0.4, 4.4, 9); ctx.fillRect(15, 2 + run * 0.4, 4.4, 9);
  ctx.beginPath(); ctx.ellipse(0, -3, 21, 10.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = w.hitT > 0 ? '#93a7b8' : '#4c5763'; ctx.lineWidth = 4.4;
  ctx.beginPath(); ctx.moveTo(-19, -6); ctx.quadraticCurveTo(-27, -10 + run * 0.3, -29, -3); ctx.stroke();
  ctx.fillStyle = w.hitT > 0 ? '#a3b5c6' : '#66727e';
  ctx.beginPath(); ctx.arc(20, -8, 8.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(26, -6); ctx.lineTo(34, -3); ctx.lineTo(26, -1); ctx.fill();
  ctx.beginPath(); ctx.moveTo(15, -14); ctx.lineTo(17, -21); ctx.lineTo(20, -14); ctx.fill();
  ctx.beginPath(); ctx.moveTo(21, -14); ctx.lineTo(24, -20); ctx.lineTo(25, -13); ctx.fill();
  ctx.fillStyle = '#ff5a4a';
  ctx.beginPath(); ctx.arc(23, -9, 1.7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (w.hp < w.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - 17, y - 30, 34, 5);
    ctx.fillStyle = '#e06a5a'; ctx.fillRect(x - 16, y - 29, 32 * (w.hp / w.maxHp), 3);
  }
}

function drawRabbit(rb) {
  const x = rb.x - S.cam.x, y = rb.y - S.cam.y;
  if (x < -50 || y < -50 || x > VIEW_W + 50 || y > VIEW_H + 50) return;
  const hop = Math.abs(Math.sin(rb.hop)) * 4;
  shadow(x, y + 5, 9);
  ctx.save(); ctx.translate(x, y - hop); ctx.scale(rb.face, 1);
  ctx.fillStyle = '#e8e2d4';
  ctx.beginPath(); ctx.ellipse(0, 0, 10, 6.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(9, -3, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(7.6, -11, 2, 6, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(11, -11, 2, 6, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#20303c'; ctx.beginPath(); ctx.arc(10.6, -3.6, 1.1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-10, -2, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDarkness() {
  const dl = daylight();
  const dark = (1 - dl) * 0.84;
  if (dark < 0.02) return;
  darkCtx.clearRect(0, 0, VIEW_W, VIEW_H);
  darkCtx.globalCompositeOperation = 'source-over';
  darkCtx.fillStyle = `rgba(10,16,38,${dark})`;
  darkCtx.fillRect(0, 0, VIEW_W, VIEW_H);
  // stars
  if (dark > 0.4) {
    darkCtx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 60; i++) {
      const sx = (i * 173) % VIEW_W, sy = (i * 97) % 200;
      darkCtx.fillRect(sx, sy, 1.6, 1.6);
    }
  }
  // punch light holes: campfires, and a soft pool around the player
  darkCtx.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r, a) => {
    const g = darkCtx.createRadialGradient(x, y, 6, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    darkCtx.fillStyle = g;
    darkCtx.beginPath(); darkCtx.arc(x, y, r, 0, Math.PI * 2); darkCtx.fill();
  };
  for (const st of S.structures) {
    if (st.type === 'campfire') {
      const flick = 1 + Math.sin(S.anim * 9 + st.seed) * 0.05;
      hole(st.x - S.cam.x, st.y - S.cam.y - 6, 270 * flick, 0.97);
    } else if (st.type === 'lantern') {
      hole(st.x - S.cam.x + 10, st.y - S.cam.y - 24, 175, 0.88);
    }
  }
  hole(S.player.x - S.cam.x, S.player.y - S.cam.y - 8, 115, 0.55);
  ctx.drawImage(darkCanvas, 0, 0);
  // warm glow over fires and lanterns
  for (const st of S.structures) {
    if (st.type !== 'campfire' && st.type !== 'lantern') continue;
    const x = st.x - S.cam.x + (st.type === 'lantern' ? 10 : 0), y = st.y - S.cam.y - (st.type === 'lantern' ? 24 : 6);
    const r = st.type === 'campfire' ? 165 : 110;
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, 'rgba(255,170,80,0.22)');
    g.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // fireflies wake as the light fades
  if (dark > 0.18) {
    for (const f of S.world.fireflies) {
      const fx = f.x + Math.sin(S.anim * f.sp + f.ph) * 26 - S.cam.x;
      const fy = f.y + Math.cos(S.anim * f.sp * 0.8 + f.ph) * 16 - S.cam.y;
      if (fx < -10 || fy < -10 || fx > VIEW_W + 10 || fy > VIEW_H + 10) continue;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(S.anim * 1.7 + f.ph * 3));
      ctx.fillStyle = `rgba(255,240,160,${0.85 * tw * dark})`;
      ctx.beginPath(); ctx.arc(fx, fy, 2.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,240,160,${0.16 * tw * dark})`;
      ctx.beginPath(); ctx.arc(fx, fy, 6.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// A warm wash at dusk and a cool one at dawn, so the hour reads at a glance.
function drawSkyTint() {
  const t = S.cycleT;
  let tint = null;
  if (t >= 88 && t < NIGHT_START) tint = `rgba(255,130,60,${0.16 * (1 - Math.abs(t - 97) / 12)})`;
  else if (t >= 150 || t < 8) tint = 'rgba(255,170,150,0.07)';
  else if (t < 20) tint = 'rgba(255,220,150,0.06)';
  if (!tint) return;
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

// ---------------------------------------------------------------- HUD
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = `rgba(14,22,18,${alpha ?? 0.78})`;
  ctx.strokeStyle = 'rgba(200,220,190,0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 9); ctx.fill(); ctx.stroke();
}
function bar(x, y, w, frac, color, label, value) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 15, 4); ctx.fill();
  ctx.fillStyle = color;
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(x + 1.5, y + 1.5, (w - 3) * clamp(frac, 0, 1), 12, 3); ctx.fill(); }
  ctx.fillStyle = '#fff';
  ctx.font = '700 10.5px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${label}  ${Math.round(value)}`, x + 7, y + 11.5);
}

function drawItemIcon(id, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (id === 'wood') {
    ctx.fillStyle = '#a9743f'; ctx.fillRect(-9, -3, 18, 6);
    ctx.fillStyle = '#c9a86a'; ctx.beginPath(); ctx.arc(9, 0, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a613c'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(9, 0, 1.8, 0, Math.PI * 2); ctx.stroke();
  } else if (id === 'stone') {
    ctx.fillStyle = '#9aa3ad';
    ctx.beginPath(); ctx.moveTo(-8, 4); ctx.lineTo(-4, -6); ctx.lineTo(4, -8); ctx.lineTo(9, -1); ctx.lineTo(7, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c3ccd4'; ctx.beginPath(); ctx.moveTo(-4, -6); ctx.lineTo(4, -8); ctx.lineTo(5, -2); ctx.lineTo(-2, -1); ctx.closePath(); ctx.fill();
  } else if (id === 'fiber') {
    ctx.strokeStyle = '#7fae4c'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 4, 7); ctx.quadraticCurveTo(i * 5, -2, i * 7, -8); ctx.stroke(); }
  } else if (id === 'berry') {
    ctx.fillStyle = '#35703a'; ctx.beginPath(); ctx.arc(0, -5, 4.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c94f6d';
    for (const [bx, by] of [[-5, 2], [0, 5], [5, 2], [0, -1]]) { ctx.beginPath(); ctx.arc(bx, by, 3.4, 0, Math.PI * 2); ctx.fill(); }
  } else if (id === 'meat') {
    ctx.fillStyle = '#d97b6c'; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 6, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2e6d4'; ctx.fillRect(4, 2, 6, 2.6);
    ctx.beginPath(); ctx.arc(11, 3, 2.4, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#b8743c'; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 6, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2e6d4'; ctx.fillRect(4, 2, 6, 2.6);
    ctx.beginPath(); ctx.arc(11, 3, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,120,0.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-4, -7); ctx.quadraticCurveTo(-2, -11, -4, -13); ctx.stroke();
  }
  ctx.restore();
}

function drawHUD() {
  const p = S.player;
  // vitals
  panel(14, 12, 238, 86);
  bar(26, 24, 214, p.hp / 100, '#e0524a', 'HEALTH', p.hp);
  bar(26, 46, 214, p.hunger / 100, '#e8963c', 'HUNGER', p.hunger);
  bar(26, 68, 214, p.stamina / 100, '#7fb069', 'STAMINA', p.stamina);

  // day dial
  panel(VIEW_W / 2 - 120, 12, 240, 62);
  ctx.fillStyle = '#fff'; ctx.font = '800 19px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`DAY ${S.day} · ${phaseName().toUpperCase()}`, VIEW_W / 2, 38);
  const frac = S.cycleT / DAY_LEN;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(VIEW_W / 2, 62, 30, Math.PI, 0); ctx.stroke();
  const a = Math.PI + frac * Math.PI;
  const sx = VIEW_W / 2 + Math.cos(a) * 30, sy = 62 + Math.sin(a) * 30;
  ctx.fillStyle = isNight() ? '#dfe9f5' : '#ffd94a';
  ctx.beginPath(); ctx.arc(sx, sy, 5.4, 0, Math.PI * 2); ctx.fill();
  ctx.font = '600 10px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
  const toNight = Math.max(0, Math.round(NIGHT_START - S.cycleT));
  const toDawn = Math.max(0, Math.round(150 - S.cycleT));
  ctx.fillText(isNight() ? `wolves hunt · dawn in ${toDawn}s` : `night falls in ${toNight}s`, VIEW_W / 2, 68);

  // minimap + score
  panel(VIEW_W - 186, 12, 172, 164);
  const mmX = VIEW_W - 176, mmY = 22, mmW = 152, mmH = 106;
  ctx.fillStyle = '#33502c'; ctx.fillRect(mmX, mmY, mmW, mmH);
  const pond = S.world.pond;
  ctx.fillStyle = '#3d7ea6';
  ctx.beginPath(); ctx.ellipse(mmX + (pond.x / WORLD_W) * mmW, mmY + (pond.y / WORLD_H) * mmH, (pond.rx / WORLD_W) * mmW, (pond.ry / WORLD_H) * mmH, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd94a';
  ctx.beginPath(); ctx.arc(mmX + (p.x / WORLD_W) * mmW, mmY + (p.y / WORLD_H) * mmH, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff8a5c';
  for (const st of S.structures) if (st.type === 'campfire') { ctx.beginPath(); ctx.arc(mmX + (st.x / WORLD_W) * mmW, mmY + (st.y / WORLD_H) * mmH, 2.6, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#ff5a4a';
  for (const w of S.wolves) { ctx.beginPath(); ctx.arc(mmX + (w.x / WORLD_W) * mmW, mmY + (w.y / WORLD_H) * mmH, 2.4, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.font = '700 11.5px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`Score ${S.stats.score} · Wolves ${S.stats.kills}`, mmX, mmY + mmH + 18);
  ctx.font = '600 10.5px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(`Comfort ${campComfort()}${S.wolves.length ? ` · ${S.wolves.length} wolves!` : ''}`, mmX, mmY + mmH + 32);

  // quest
  panel(14, VIEW_H - 92, 330, 78);
  ctx.fillStyle = '#ffd98a'; ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('QUEST', 28, VIEW_H - 66);
  ctx.fillStyle = '#fff'; ctx.font = '600 14.5px system-ui, sans-serif';
  ctx.fillText(QUESTS[S.quest], 28, VIEW_H - 44);
  ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.font = '500 11.5px system-ui, sans-serif';
  ctx.fillText(S.quest === 0 ? `Gathered ${Math.min(8, S.stats.gathered)} / 8` : S.quest === 3 ? 'Keep the fire between you and the wolves' : 'B build · Q eat · C cook at fire', 28, VIEW_H - 24);

  // tool + hotbar
  const toolName = S.tools.spear ? 'Spear' : S.tools.axe ? 'Stone axe' : 'Hands';
  panel(VIEW_W / 2 - 316, VIEW_H - 86, 118, 72);
  ctx.fillStyle = '#ffd98a'; ctx.font = '800 10.5px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('TOOL', VIEW_W / 2 - 257, VIEW_H - 62);
  ctx.fillStyle = '#fff'; ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(toolName, VIEW_W / 2 - 257, VIEW_H - 40);
  ctx.font = '500 10px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(S.tools.spear ? 'dmg 22' : S.tools.axe ? 'fast gather' : 'dmg 12', VIEW_W / 2 - 257, VIEW_H - 24);

  const slot = 62, gap = 7, totalW = ITEMS.length * slot + (ITEMS.length - 1) * gap;
  const startX = VIEW_W / 2 - totalW / 2 + 66;
  ITEMS.forEach((item, i) => {
    const x = startX + i * (slot + gap), y = VIEW_H - 86;
    panel(x, y, slot, 72, 0.82);
    drawItemIcon(item.id, x + slot / 2, y + 26, 1.15);
    ctx.fillStyle = '#fff'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(S.inv[item.id]), x + slot / 2, y + 52);
    ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.fillText(item.name.toUpperCase(), x + slot / 2, y + 65);
  });

  // controls hint
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.66)'; ctx.font = '500 11px system-ui, sans-serif';
  ctx.fillText('WASD move · Click gather/fight · Shift sprint · P pause · M mute', VIEW_W - 16, VIEW_H - 16);

  // banner + message
  if (S.bannerT > 0 && S.banner) {
    ctx.textAlign = 'center';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillText(S.banner, VIEW_W / 2 + 2, 128 + 2);
    ctx.fillStyle = '#fff3d6';
    ctx.fillText(S.banner, VIEW_W / 2, 128);
  }
  if (S.msgT > 0 && S.msg) {
    ctx.textAlign = 'center';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillText(S.msg, VIEW_W / 2 + 1, VIEW_H - 104 + 1);
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(S.msg, VIEW_W / 2, VIEW_H - 104);
  }
  if (p.hurtT > 0) {
    ctx.fillStyle = `rgba(200,40,30,${p.hurtT * 0.35})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

function drawBuildMenu() {
  if (!S.buildOpen) return;
  const w = 300, x = VIEW_W - w - 16, y = 176;
  const rowH = 46;
  panel(x, y, w, 44 + BUILDS.length * rowH + 30, 0.92);
  ctx.fillStyle = '#ffd98a'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('BUILD & CRAFT', x + 16, y + 28);
  BUILDS.forEach((b, i) => {
    const ry = y + 44 + i * rowH;
    const owned = b.kind === 'craft' && S.tools[b.id];
    const afford = canAfford(b.cost) && !owned && !(b.needsBench && !nearBench(S.player.x, S.player.y));
    if (i === S.buildSel) { ctx.fillStyle = 'rgba(255,217,138,0.16)'; ctx.beginPath(); ctx.roundRect(x + 8, ry, w - 16, rowH - 5, 7); ctx.fill(); }
    ctx.fillStyle = owned ? '#8fd06a' : afford ? '#fff' : 'rgba(255,255,255,0.45)';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${b.name}${owned ? ' ✓' : ''}`, x + 16, ry + 19);
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillStyle = afford ? 'rgba(255,255,255,0.75)' : 'rgba(255,170,150,0.8)';
    ctx.fillText(`${costText(b.cost)} — ${b.desc}`, x + 16, ry + 35);
  });
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '500 11px system-ui, sans-serif';
  ctx.fillText('1-9 choose · F / click place · B close', x + 16, y + 44 + BUILDS.length * rowH + 18);
  // ghost
  const def = BUILDS[S.buildSel];
  if (def && def.kind === 'build' && S.ghost) {
    const gx = S.ghost.x - S.cam.x, gy = S.ghost.y - S.cam.y;
    ctx.save();
    ctx.globalAlpha = 0.55;
    drawStructure({ type: def.id, x: S.ghost.x, y: S.ghost.y, hp: 50, maxHp: 50, r: 22, seed: 1 });
    ctx.restore();
    ctx.strokeStyle = ghostValid(S.ghost.x, S.ghost.y) && canAfford(def.cost) ? '#8fd06a' : '#e0524a';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(gx, gy, 30, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawTitle() {
  ctx.fillStyle = 'rgba(8,14,12,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(VIEW_W / 2 - 330, 120, 660, 420, 0.9);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd98a'; ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillText('MOSSLIGHT HOLLOW', VIEW_W / 2, 205);
  ctx.fillStyle = '#d8ecd2'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('Gather by day. Build before dark. Hold the firelight at night.', VIEW_W / 2, 240);
  ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.font = '500 15px system-ui, sans-serif';
  const lines = [
    'WASD / arrows — move        Mouse — aim        Click / Space — gather & fight',
    'Shift — sprint        Q — eat        C — cook meat at a fire',
    'B — build menu (campfire, palisade, spikes, lantern, garden, workbench, tent, axe, spear)',
    'Hunt rabbits and deer by day. Hunger always falls.',
    'Wolves — and their alpha — come at night and fear the fire, a little.',
    'Survive as many days as you can.',
  ];
  lines.forEach((ln, i) => ctx.fillText(ln, VIEW_W / 2, 292 + i * 30));
  ctx.fillStyle = '#8fd06a'; ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillText('Click or press Enter to start', VIEW_W / 2, 486);
}

function drawOver() {
  ctx.fillStyle = 'rgba(10,8,10,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(VIEW_W / 2 - 300, 150, 600, 360, 0.92);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff9d8a'; ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText('THE HOLLOW CLAIMS YOU', VIEW_W / 2, 225);
  ctx.fillStyle = '#fff'; ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(`You survived to Day ${S.day} · Score ${S.stats.score}`, VIEW_W / 2, 272);
  ctx.font = '500 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(`Gathered ${S.stats.gathered} · Wolves felled ${S.stats.kills} · Structures built ${S.stats.built}`, VIEW_W / 2, 308);
  ctx.fillText('The fire goes out. The moss keeps what it catches.', VIEW_W / 2, 342);
  ctx.fillStyle = '#8fd06a'; ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText('Press Enter to try again', VIEW_W / 2, 430);
}

function render() {
  drawGround();
  const drawables = [];
  for (const nd of S.world.nodes) drawables.push({ y: nd.y, fn: () => drawNode(nd) });
  for (const st of S.structures) drawables.push({ y: st.y + 4, fn: () => drawStructure(st) });
  for (const rb of S.rabbits) drawables.push({ y: rb.y, fn: () => drawRabbit(rb) });
  for (const dr of S.deer) drawables.push({ y: dr.y, fn: () => drawDeer(dr) });
  for (const w of S.wolves) drawables.push({ y: w.y, fn: () => drawWolf(w) });
  drawables.push({ y: S.player.y, fn: drawPlayer });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.fn();
  // particles
  for (const pt of S.particles) {
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x - S.cam.x, pt.y - S.cam.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // birds overhead
  ctx.strokeStyle = 'rgba(30,44,36,0.75)'; ctx.lineWidth = 2;
  for (const b of S.birds) {
    const bx = b.x - S.cam.x, by = b.y - S.cam.y, flap = Math.sin(b.ph) * 4;
    ctx.beginPath();
    ctx.moveTo(bx - 8, by + flap); ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
    ctx.quadraticCurveTo(bx + 3, by - 3, bx + 8, by + flap);
    ctx.stroke();
  }
  drawDarkness();
  drawSkyTint();
  // soft vignette keeps the eye on the camp
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vg.addColorStop(0, 'rgba(6,12,8,0)');
  vg.addColorStop(1, 'rgba(6,12,8,0.30)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // floaters stay readable above the dark
  ctx.textAlign = 'center'; ctx.font = '800 14px system-ui, sans-serif';
  for (const f of S.floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(f.text, f.x - S.cam.x + 1, f.y - S.cam.y + 1);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x - S.cam.x, f.y - S.cam.y);
  }
  ctx.globalAlpha = 1;
  if (S.screen === 'play' || S.screen === 'over') drawHUD();
  if (S.screen === 'play') drawBuildMenu();
  if (S.screen === 'title') drawTitle();
  if (S.screen === 'over') drawOver();
  if (S.paused && S.screen === 'play') {
    ctx.fillStyle = 'rgba(8,12,10,0.5)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#fff'; ctx.font = '800 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED — P to resume', VIEW_W / 2, VIEW_H / 2);
  }
}

// ---------------------------------------------------------------- input
function startGame() {
  initAudio();
  if (S.screen === 'title') { S.screen = 'play'; announce('Day 1 — gather wood and stone'); }
  else if (S.screen === 'over') { reset(S.seed + 1); S.screen = 'play'; }
}

function tryPlace() {
  const def = BUILDS[S.buildSel];
  if (!def) return;
  if (def.kind === 'craft') { craft(def.id); return; }
  if (!S.ghost) return;
  if (!ghostValid(S.ghost.x, S.ghost.y)) { sfx.denied(); say('Cannot build there'); return; }
  if (placeStructure(def.id, S.ghost.x, S.ghost.y)) {
    sfx.build();
    say(`${def.name} built`);
    if (def.id === 'campfire') announce('Fire lit — cook here, wolves keep their distance');
  }
}

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  S.keys[key] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) e.preventDefault();
  if (S.screen !== 'play') {
    if (key === 'enter') startGame();
    return;
  }
  if (key === 'p') S.paused = !S.paused;
  if (key === 'm') say(toggleMute() ? 'Muted' : 'Sound on');
  if (S.paused) return;
  if (key === 'q') eat();
  if (key === 'c') cook();
  if (key === 'b') { S.buildOpen = !S.buildOpen; if (S.buildOpen) say('Build menu — 1-9 choose, F place'); }
  if (key === 'escape') S.buildOpen = false;
  if (key === 'f' && S.buildOpen) tryPlace();
  const num = parseInt(key, 10);
  if (S.buildOpen && num >= 1 && num <= BUILDS.length) {
    S.buildSel = num - 1;
    if (BUILDS[S.buildSel].kind === 'craft') craft(BUILDS[S.buildSel].id);
  }
});
window.addEventListener('keyup', (e) => { S.keys[e.key.toLowerCase()] = false; });

function setMouse(e) {
  const rect = canvas.getBoundingClientRect();
  S.mouse.x = ((e.clientX - rect.left) / rect.width) * VIEW_W;
  S.mouse.y = ((e.clientY - rect.top) / rect.height) * VIEW_H;
  if (S.buildOpen) {
    const gx = Math.round((S.cam.x + S.mouse.x) / 16) * 16;
    const gy = Math.round((S.cam.y + S.mouse.y) / 16) * 16;
    S.ghost = { x: gx, y: gy };
  }
}
canvas.addEventListener('mousemove', setMouse);
canvas.addEventListener('mousedown', (e) => {
  setMouse(e);
  initAudio();
  if (S.screen !== 'play') { startGame(); return; }
  if (S.buildOpen) { tryPlace(); return; }
  S.mouse.down = true;
});
window.addEventListener('mouseup', () => { S.mouse.down = false; });
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); initAudio(); if (S.screen !== 'play') startGame(); }, { passive: false });

// ---------------------------------------------------------------- screenshot scenes
// ?shot=cover|day|build|combat stages a real moment of play — built with the game's own
// build, craft, gather and combat functions — then holds it still for the camera.
function stageShot(name) {
  reset(7);
  S.screen = 'play';
  const p = S.player;
  const cx = WORLD_W / 2, cy = WORLD_H / 2;
  S.cam.x = clamp(cx - VIEW_W / 2, 0, WORLD_W - VIEW_W);
  S.cam.y = clamp(cy - VIEW_H / 2, 0, WORLD_H - VIEW_H);
  const stock = (inv) => { Object.assign(S.inv, inv); S.stats.gathered = 26; };
  const camp = () => {
    placeStructure('campfire', cx + 66, cy + 26, true);
    placeStructure('wall', cx - 90, cy - 78, true);
    placeStructure('wall', cx - 34, cy - 96, true);
    placeStructure('wall', cx + 128, cy - 70, true);
    placeStructure('wall', cx + 20, cy - 104, true);
    placeStructure('wall', cx - 148, cy - 52, true);
    placeStructure('tent', cx - 165, cy + 18, true);
    placeStructure('workbench', cx + 150, cy + 84, true);
    placeStructure('spikes', cx + 40, cy - 118, true);
    placeStructure('spikes', cx - 110, cy - 112, true);
    placeStructure('lantern', cx - 128, cy + 74, true);
    placeStructure('lantern', cx + 196, cy - 8, true);
    placeStructure('garden', cx - 60, cy + 104, true);
    const garden = S.structures.find(st => st.type === 'garden');
    if (garden) garden.berries = 3;
    // the camp clearing: no tree or rock grows through a built structure
    S.world.nodes = S.world.nodes.filter(nd => !S.structures.some(st => dist(nd.x, nd.y, st.x, st.y) < 58));
    S.floaters.length = 0; S.msg = ''; S.msgT = 0;
  };

  if (name === 'day') {
    S.cycleT = 34;
    stock({ wood: 7, stone: 4, fiber: 3, berry: 5, meat: 1, cooked: 0 });
    p.hp = 96; p.hunger = 78;
    S.quest = 1;
    // stand at a tree mid-chop, chips in the air
    const tree = S.world.nodes.find(nd => nd.kind === 'tree' && dist(nd.x, nd.y, cx, cy) < 420) || S.world.nodes[0];
    p.x = tree.x - 34; p.y = tree.y + 12;
    S.cam.x = clamp(p.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
    S.cam.y = clamp(p.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
    p.aim = Math.atan2(tree.y - p.y, tree.x - p.x); p.face = 1; p.swing = 0.55;
    tree.hp = 3; tree.shake = 0.2;
    burst(tree.x, tree.y - 30, '#7fae4c', 9, 80, 0.7, 3.2);
    floater(tree.x, tree.y - 52, '+1 Wood', '#e8c98a');
    S.rabbits[0].x = p.x + 150; S.rabbits[0].y = p.y + 60;
    S.rabbits[1].x = p.x - 170; S.rabbits[1].y = p.y - 40;
    S.deer[0].x = p.x + 230; S.deer[0].y = p.y - 90; S.deer[0].face = -1;
    S.birds.push({ x: p.x - 160, y: p.y - 210, vx: 100, ph: 1.2 }, { x: p.x - 110, y: p.y - 180, vx: 100, ph: 2.6 });
    announce('Day 1 — gather before dark');
    S.anim = 12.4;
  } else if (name === 'build') {
    S.cycleT = 52;
    stock({ wood: 14, stone: 8, fiber: 7, berry: 4, meat: 2, cooked: 1 });
    p.hp = 100; p.hunger = 84;
    S.quest = 2; S.questFlags.ate = true;
    camp();
    craft('axe', true);
    S.floaters.length = 0; S.msg = ''; S.msgT = 0;
    S.buildOpen = true; S.buildSel = 1; // palisade selected
    S.ghost = { x: cx + 84, y: cy - 96 };
    p.x = cx - 20; p.y = cy + 6; p.aim = -0.5; p.face = 1;
    floater(cx + 66, cy - 16, 'Campfire lit', '#ffd98a');
    announce('Build before dark');
    S.anim = 20.8;
  } else if (name === 'combat') {
    S.cycleT = 132;
    stock({ wood: 9, stone: 5, fiber: 4, berry: 2, meat: 2, cooked: 1 });
    p.hp = 71; p.hunger = 48; p.hurtT = 0.2;
    S.quest = 3;
    camp();
    craft('axe', true); craft('spear', true);
    S.floaters.length = 0; S.msg = ''; S.msgT = 0;
    p.x = cx - 10; p.y = cy + 4;
    spawnWolf(cx + 96, cy - 22, true);
    spawnWolf(cx + 170, cy + 64);
    spawnWolf(cx - 150, cy - 90);
    spawnWolf(cx - 210, cy + 60);
    const w = S.wolves[0];
    w.hp = 14; w.hitT = 0.16; w.face = -1;
    p.aim = Math.atan2(w.y - p.y, w.x - p.x); p.face = 1; p.swing = 0.5;
    burst(w.x, w.y, '#b8c4ce', 10, 90, 0.5, 3.2);
    floater(w.x, w.y - 30, '-22', '#ffd98a');
    floater(p.x, p.y - 34, '-8', '#ff9d8a');
    announce('Night 1 — hold the firelight');
    S.anim = 31.6;
  } else { // cover: the lit camp at night, wolves at the edge of the light
    S.cycleT = 124;
    stock({ wood: 11, stone: 6, fiber: 5, berry: 3, meat: 1, cooked: 2 });
    p.hp = 84; p.hunger = 62;
    S.quest = 3;
    camp();
    craft('axe', true); craft('spear', true);
    S.floaters.length = 0; S.msg = ''; S.msgT = 0;
    p.x = cx - 6; p.y = cy + 10;
    spawnWolf(cx + 185, cy - 52, true);
    spawnWolf(cx + 208, cy + 58);
    spawnWolf(cx - 195, cy - 98);
    spawnWolf(cx + 240, cy - 130);
    for (const w of S.wolves) w.face = w.x > p.x ? -1 : 1;
    p.aim = Math.atan2(S.wolves[0].y - p.y, S.wolves[0].x - p.x); p.face = 1;
    floater(cx + 66, cy - 22, 'Cooked meat ready', '#ffd98a');
    announce('Night 1 — hold the firelight');
    S.anim = 26.2;
  }
  S.bannerT = 3;
  S.stats.score = score();
  render();
  window.__shotReady = true;
}

// ---------------------------------------------------------------- main loop
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
reset(7);
if (shotName) {
  stageShot(shotName);
} else {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (S.screen === 'play' && !S.paused) update(dt);
    else S.anim += dt;
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
