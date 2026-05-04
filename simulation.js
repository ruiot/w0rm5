import {
  PW, PH, GRID, STEP_SLOW, STEP_FAST, RAMP_FRAMES, TURN_PROB, EDGE_TURN_P, DIRS,
  MAX_SPAWN, MAX_SEGS, GW, GH, PALETTE, PLAYER_RGB_ALIVE,
  HUNT_RADIUS, ATTACKER_RADIUS, EMERGE_FRAMES, OUCH_FRAMES, FOOD_ROT_FRAMES, States,
} from './config.js?v=0.1.16';
import { world, setState, setLabel } from './state.js?v=0.1.16';

// ── helpers ───────────────────────────────────────────────────────────────────
function angleToDir(angle) {
  const deg = (angle * 180/Math.PI % 360 + 360) % 360;
  if (deg < 45 || deg >= 315) return 0;
  if (deg < 135) return 1;
  if (deg < 225) return 2;
  return 3;
}

function mkRgb() {
  const [r,g,b] = PALETTE[(Math.random()*PALETTE.length)|0];
  const j = () => ((Math.random()*24-12)|0);
  return [
    Math.max(0, Math.min(255, r+j())),
    Math.max(0, Math.min(255, g+j())),
    Math.max(0, Math.min(255, b+j())),
  ];
}

function gridStep(seg, dir, maxX, maxY) {
  const [ddx, ddy] = DIRS[dir];
  let nx = seg.x + ddx * GRID;
  let ny = seg.y + ddy * GRID;
  if (nx < 0 || nx >= maxX || ny < 0 || ny >= maxY) {
    const alts = [(dir+1)%4, (dir+3)%4, (dir+2)%4];
    for (const d of alts) {
      const tx = seg.x + DIRS[d][0]*GRID;
      const ty = seg.y + DIRS[d][1]*GRID;
      if (tx >= 0 && tx < maxX && ty >= 0 && ty < maxY) {
        dir = d; nx = tx; ny = ty; break;
      }
    }
    nx = Math.max(0, Math.min(maxX - GRID, nx));
    ny = Math.max(0, Math.min(maxY - GRID, ny));
  }
  return { nx, ny, dir };
}

function gIdx(x, y) {
  return ((y / GRID) | 0) * GW + ((x / GRID) | 0);
}

// Convert a dead agent into food cells (with grid guard).
// Captures deadPlayerHeadIdx for reincarnation if it's the player.
function setFood(idx, val) {
  world.grid[idx]    = val;
  world.foodAge[idx] = world.simFrame;
}

function killAgent(a) {
  if (!a.alive) return;
  a.alive = false;
  world.aliveCount--;
  if (a.isPlayer && a.segs.length > 0) {
    world.deadPlayerHeadIdx = gIdx(a.segs[0].x, a.segs[0].y);
    a.isPlayer = false;
  }
  const grid = world.grid;
  for (const seg of a.segs) {
    const idx = gIdx(seg.x, seg.y);
    if (grid[idx] === a.liveVal) setFood(idx, a.foodVal);
  }
  a.segs = [];
}

// ── init ──────────────────────────────────────────────────────────────────────
export function initSimulation() {
  world.grid    = new Int16Array(GW * GH);
  world.foodAge = new Int32Array(GW * GH);
}

// ── spawn ─────────────────────────────────────────────────────────────────────
export function spawnAgents(px) {
  world.grid.fill(0);
  world.foodAge.fill(0);
  world.deadPlayerHeadIdx = null;
  world.frozen            = false;

  // shuffle
  for (let i = px.length-1; i > 0; i--) {
    const j = (Math.random()*(i+1))|0;
    [px[i], px[j]] = [px[j], px[i]];
  }

  // dedupe by grid cell — prevents instant mass die-off on spawn
  const seen = new Set();
  const agents = [];
  for (let i = 0; i < px.length && agents.length < MAX_SPAWN; i++) {
    const { x, y, a: ea } = px[i];
    const gx = Math.round(x/GRID)*GRID;
    const gy = Math.round(y/GRID)*GRID;
    const k = gx + ',' + gy;
    if (seen.has(k)) continue;
    seen.add(k);
    const enc = agents.length + 1; // 1-based; enc=0 unused
    const r0 = Math.random();
    const aType = r0 < 0.80 ? 'hunter' : r0 < 0.96 ? 'wanderer' : 'attacker';
    agents.push({
      segs:        [{ x: gx, y: gy }],
      dir:         angleToDir(ea),
      timer:       ((Math.random()*STEP_SLOW)|0) + 1,
      alive:       true,
      rgb:         mkRgb(),
      type:        aType,
      liveVal:     (enc << 1) | 1,
      foodVal:     enc << 1,
      isPlayer:    false,
      autopilot:   false,
      dirQueue:    [],
      growPending: 0,
      ouchUntil:   0,
    });
  }

  const grid = world.grid;
  for (const a of agents) {
    grid[gIdx(a.segs[0].x, a.segs[0].y)] = a.liveVal;
  }

  // Pick player: agent whose head is closest to (PW/2, PH/2)
  if (agents.length > 0) {
    const cx = PW / 2, cy = PH / 2;
    let bestI = 0, bestD2 = Infinity;
    for (let i = 0; i < agents.length; i++) {
      const s = agents[i].segs[0];
      const d2 = (s.x - cx)*(s.x - cx) + (s.y - cy)*(s.y - cy);
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
    const p = agents[bestI];
    p.isPlayer  = true;
    p.autopilot = true;
    p.type      = 'hunter';
    p.rgb       = PLAYER_RGB_ALIVE.slice();
  }

  world.agents      = agents;
  world.aliveCount  = agents.length;
  world.nAgents0    = agents.length;
  world.simFrame    = 0;
  world.emergeFrame = 0;
  world.edgeFade    = 1;
  world.endgame     = false;
  console.log('[sim] spawned', agents.length, 'agents (deduped from', px.length, 'edge pixels)');
}

// ── EMERGE step (face at full opacity, snakes frozen) ────────────────────────
export function emergeStep() {
  world.emergeFrame++;
  // edgeFade stays at 1 during EMERGE; it fades from 1→0 once SIM starts
  if (world.emergeFrame >= EMERGE_FRAMES) {
    setState(States.SIM, 'emerged');
    setLabel('', false);
  }
}

// ── per-frame sim step ────────────────────────────────────────────────────────
export function simStep() {
  if (world.frozen) return;
  world.simFrame++;
  // Face overlay fades in sync with speed ramp (both over RAMP_FRAMES)
  world.edgeFade = Math.max(0, 1 - world.simFrame / RAMP_FRAMES);
  const { agents, grid, foodAge } = world;
  const { edgeMap, angleMap } = world;

  // Rot scan every 30 frames — expire food cells older than FOOD_ROT_FRAMES
  if (world.simFrame % 30 === 0) {
    const cutoff = world.simFrame - FOOD_ROT_FRAMES;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] > 0 && (grid[i] & 1) === 0 && foodAge[i] > 0 && foodAge[i] < cutoff) {
        grid[i]    = 0;
        foodAge[i] = 0;
        if (world.deadPlayerHeadIdx === i) {
          world.deadPlayerHeadIdx = null;
          // Dead player's head food rotted with no reincarnation — show ↻
          if (!world.agents.some(a => a.isPlayer && a.alive)) world.endgame = true;
        }
      }
    }
  }

  // Linear ramp: slow at sim start, full speed after RAMP_FRAMES
  const t           = Math.min(1, world.simFrame / RAMP_FRAMES);
  const dynamicStep = Math.round(STEP_SLOW + (STEP_FAST - STEP_SLOW) * t);

  for (let ai = 0; ai < agents.length; ai++) {
    const a = agents[ai];
    if (!a.alive || --a.timer > 0) continue;
    a.timer = dynamicStep;

    const hx = a.segs[0].x, hy = a.segs[0].y;
    const back = (a.dir + 2) % 4;
    const tailIdx = gIdx(a.segs[a.segs.length - 1].x, a.segs[a.segs.length - 1].y);

    // ── steering ────────────────────────────────────────────────────────────
    const manualPlayer = a.isPlayer && !a.autopilot;

    if (manualPlayer) {
      // Dequeue one direction; skip any that became a U-turn since enqueue
      while (a.dirQueue.length > 0) {
        const next = a.dirQueue.shift();
        if (next !== back) { a.dir = next; break; }
      }
    } else if (a.type === 'hunter') {
      // Seek nearest food cell (dead segments)
      const gcx0 = (hx / GRID) | 0, gcy0 = (hy / GRID) | 0;
      let bestD2 = Infinity, foodDir = -1;
      for (let gy = -HUNT_RADIUS; gy <= HUNT_RADIUS; gy++) {
        for (let gx = -HUNT_RADIUS; gx <= HUNT_RADIUS; gx++) {
          const cx = gcx0 + gx, cy = gcy0 + gy;
          if (cx < 0 || cx >= GW || cy < 0 || cy >= GH) continue;
          const v = grid[cy * GW + cx];
          if (v > 0 && (v & 1) === 0) {
            const fx = cx * GRID, fy = cy * GRID;
            const d2 = (fx-hx)*(fx-hx) + (fy-hy)*(fy-hy);
            if (d2 < bestD2) {
              bestD2 = d2;
              foodDir = Math.abs(fx-hx) >= Math.abs(fy-hy)
                ? (fx > hx ? 0 : 2)
                : (fy > hy ? 1 : 3);
            }
          }
        }
      }
      if (foodDir >= 0 && foodDir !== back) {
        a.dir = foodDir;
      } else if (Math.random() < TURN_PROB) {
        a.dir = (a.dir + (Math.random() < 0.5 ? 1 : 3)) % 4;
      }
      // Edge-affinity bias
      if (Math.random() < EDGE_TURN_P && edgeMap && edgeMap[hy*PW+hx]) {
        const pref = angleToDir(angleMap[hy*PW+hx]);
        if (pref !== back) a.dir = pref;
      }
    } else if (a.type === 'attacker') {
      // Seek nearest live foreign body cell — aims to body-bite
      const gcx0 = (hx / GRID) | 0, gcy0 = (hy / GRID) | 0;
      let bestD2 = Infinity, atkDir = -1;
      for (let gy = -ATTACKER_RADIUS; gy <= ATTACKER_RADIUS; gy++) {
        for (let gx = -ATTACKER_RADIUS; gx <= ATTACKER_RADIUS; gx++) {
          const cx = gcx0 + gx, cy = gcy0 + gy;
          if (cx < 0 || cx >= GW || cy < 0 || cy >= GH) continue;
          const v = grid[cy * GW + cx];
          if (v > 0 && (v & 1) === 1 && v !== a.liveVal) { // live foreign cell
            const fx = cx * GRID, fy = cy * GRID;
            const d2 = (fx-hx)*(fx-hx) + (fy-hy)*(fy-hy);
            if (d2 < bestD2) {
              bestD2 = d2;
              atkDir = Math.abs(fx-hx) >= Math.abs(fy-hy)
                ? (fx > hx ? 0 : 2)
                : (fy > hy ? 1 : 3);
            }
          }
        }
      }
      if (atkDir >= 0 && atkDir !== back) {
        a.dir = atkDir;
      } else {
        // No live prey in range — scavenge food like a hunter
        let bestD2 = Infinity, foodDir = -1;
        for (let gy = -HUNT_RADIUS; gy <= HUNT_RADIUS; gy++) {
          for (let gx = -HUNT_RADIUS; gx <= HUNT_RADIUS; gx++) {
            const cx = gcx0 + gx, cy = gcy0 + gy;
            if (cx < 0 || cx >= GW || cy < 0 || cy >= GH) continue;
            const v = grid[cy * GW + cx];
            if (v > 0 && (v & 1) === 0) {
              const fx = cx * GRID, fy = cy * GRID;
              const d2 = (fx-hx)*(fx-hx) + (fy-hy)*(fy-hy);
              if (d2 < bestD2) {
                bestD2 = d2;
                foodDir = Math.abs(fx-hx) >= Math.abs(fy-hy)
                  ? (fx > hx ? 0 : 2)
                  : (fy > hy ? 1 : 3);
              }
            }
          }
        }
        if (foodDir >= 0 && foodDir !== back) {
          a.dir = foodDir;
        } else if (Math.random() < TURN_PROB) {
          a.dir = (a.dir + (Math.random() < 0.5 ? 1 : 3)) % 4;
        }
      }
    } else {
      // Wanderer: random walk + edge-affinity
      if (Math.random() < TURN_PROB)
        a.dir = (a.dir + (Math.random() < 0.5 ? 1 : 3)) % 4;
      if (Math.random() < EDGE_TURN_P && edgeMap && edgeMap[hy*PW+hx]) {
        const pref = angleToDir(angleMap[hy*PW+hx]);
        if (pref !== back) a.dir = pref;
      }
    }

    // Self-avoidance for all AI types
    if (!manualPlayer) {
      const canMove = (d) => {
        if (d === back) return false;
        const tx = hx + DIRS[d][0]*GRID, ty = hy + DIRS[d][1]*GRID;
        if (tx < 0 || tx >= PW || ty < 0 || ty >= PH) return false;
        const idx = gIdx(tx, ty);
        return grid[idx] !== a.liveVal || idx === tailIdx;
      };
      if (!canMove(a.dir)) {
        const opts = [(a.dir+1)%4, (a.dir+3)%4].filter(canMove);
        if (opts.length) {
          a.dir = opts[(Math.random()*opts.length)|0];
        } else {
          // fully boxed — pick any non-back in-bounds dir; self-bite truncates but snake survives
          const any = [a.dir, (a.dir+1)%4, (a.dir+3)%4].filter(d => {
            const tx = hx + DIRS[d][0]*GRID, ty = hy + DIRS[d][1]*GRID;
            return tx >= 0 && tx < PW && ty >= 0 && ty < PH;
          });
          if (any.length) a.dir = any[(Math.random()*any.length)|0];
        }
      }
    }

    const { nx, ny, dir } = gridStep(a.segs[0], a.dir, PW, PH);
    a.dir = dir;
    const destIdx = gIdx(nx, ny);

    // "Step into own tail" is legal — tail vacates this tick, treat as empty.
    const destVal = destIdx === tailIdx ? 0 : grid[destIdx];

    if (destVal === 0) {
      // ── empty / own-tail ──────────────────────────────────────────────────
      if (a.growPending > 0) {
        a.growPending--;
        a.segs.unshift({ x: nx, y: ny });
        if (a.segs.length > MAX_SEGS) a.segs.pop();
        grid[destIdx] = a.liveVal;
      } else {
        if (grid[tailIdx] === a.liveVal) grid[tailIdx] = 0;
        a.segs.unshift({ x: nx, y: ny });
        a.segs.pop();
        grid[destIdx] = a.liveVal;
      }
    } else if ((destVal & 1) === 0) {
      // ── food ──────────────────────────────────────────────────────────────
      a.segs.unshift({ x: nx, y: ny });
      if (a.segs.length > MAX_SEGS) a.segs.pop();
      grid[destIdx]    = a.liveVal;
      foodAge[destIdx] = 0;

      // Reincarnation: eating the dead player's head cell transfers playerhood
      if (destIdx === world.deadPlayerHeadIdx) {
        a.isPlayer  = true;
        a.autopilot = true;   // hunter AI until player swipes
        a.dirQueue  = [];
        a.rgb       = PLAYER_RGB_ALIVE.slice();
        world.deadPlayerHeadIdx = null;
        console.log('[sim] reincarnation: agent', ai, 'is now player (autopilot)');
      }
    } else {
      // ── live body — BITE ──────────────────────────────────────────────────
      const enc = destVal >> 1;
      const bi  = enc - 1;
      const b   = agents[bi];
      if (!b || !b.alive) {
        // Stale grid entry — clear and bail
        grid[destIdx] = 0;
        continue;
      }

      // Find k: which segment of b is at destIdx
      let k = -1;
      for (let i = 0; i < b.segs.length; i++) {
        if (gIdx(b.segs[i].x, b.segs[i].y) === destIdx) { k = i; break; }
      }
      if (k < 0) {
        // Grid/segs disagreement — skip this move
        continue;
      }

      if (k === 0) {
        // Head-on — bigger wins, equal both die
        const aLen = a.segs.length, bLen = b.segs.length;
        if (a === b) {
          // self head-on impossible (head moves away from own segs[0]); skip safely
        } else if (aLen > bLen) {
          // A wins: B dies, A grows by 1 (eats B's head cell)
          killAgent(b);
          a.segs.unshift({ x: nx, y: ny });
          if (a.segs.length > MAX_SEGS) a.segs.pop();
          grid[destIdx] = a.liveVal;
          // A now occupies destIdx as a live cell — food never materializes there.
          // If B was the player, reincarnate into A immediately instead of waiting for food.
          if (world.deadPlayerHeadIdx === destIdx) {
            a.isPlayer  = true;
            a.autopilot = true;   // hunter AI until player swipes
            a.dirQueue  = [];
            a.rgb       = PLAYER_RGB_ALIVE.slice();
            world.deadPlayerHeadIdx = null;
          }
        } else if (aLen < bLen) {
          // A loses: A dies, B grows by 1 (deferred)
          b.growPending++;
          killAgent(a);
        } else {
          // Equal — mutual annihilation
          killAgent(a);
          killAgent(b);
        }
      } else {
        // Body bite: A eats segment k of B, B truncates to length k
        // Drop food cells for B's segs[k+1..end]
        for (let i = k + 1; i < b.segs.length; i++) {
          const idx = gIdx(b.segs[i].x, b.segs[i].y);
          if (grid[idx] === b.liveVal) setFood(idx, b.foodVal);
        }
        if (a === b) {
          // Self-bite at k > 0:
          // segs becomes [newHead, segs[0], ..., segs[k-1]], length = k+1
          a.segs.length = k;
          a.segs.unshift({ x: nx, y: ny });
          // grid[destIdx] was a.liveVal already; reaffirm
          grid[destIdx] = a.liveVal;
        } else {
          // Truncate B — flash ouch
          b.segs.length = k;
          b.ouchUntil = world.frameTick + OUCH_FRAMES;
          // A grows by 1
          a.segs.unshift({ x: nx, y: ny });
          if (a.segs.length > MAX_SEGS) a.segs.pop();
          grid[destIdx] = a.liveVal;
        }
      }
    }
  }

  // End-state: lone survivor wanders freely; restart button appears via main.js
  if (!world.endgame && world.aliveCount <= 1) {
    world.endgame = true;
  }
}
