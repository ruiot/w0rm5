import {
  States, MAX_SEGS, BALL_R_BASE, BALL_R_GROW, PW, PH,
  DEAD_RGB, PLAYER_RGB_DEAD, GW, GH, GRID,
  FOOD_ROT_FRAMES, FOOD_FADE_FRAMES,
} from './config.js?v=0.1.16';
import { world } from './state.js?v=0.1.16';

let ctx, cv;
let _ms = 1, _ox = 0, _oy = 0, _cw = 1, _ch = 1;

export function initRender() {
  cv  = document.getElementById('c');
  ctx = cv.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
}

function resize() {
  cv.width  = window.innerWidth;
  cv.height = window.innerHeight;
}

// In portrait, rotate the sim 90° so the landscape 4:3 grid fills the tall screen.
// _cw/_ch = effective canvas dims in sim's coordinate frame (swapped in portrait).
function updateTransform() {
  const portrait = cv.height > cv.width;
  _cw = portrait ? cv.height : cv.width;
  _ch = portrait ? cv.width  : cv.height;
  _ms = Math.min(_cw / PW, _ch / PH);
  _ox = (_cw - PW * _ms) * 0.5;
  _oy = (_ch - PH * _ms) * 0.5;
}

function sx(x) { return _ox + x * _ms; }
function sy(y) { return _oy + y * _ms; }
function minScale() { return _ms; }
function drawEdge(img) { ctx.drawImage(img, _ox, _oy, PW * _ms, PH * _ms); }

function drawAgent(a, opts = {}) {
  const segs = a.segs;
  if (!segs.length) return;
  const flat = !!opts.flat;
  const ouch = world.frameTick < (a.ouchUntil || 0);
  const [r, g, b] = ouch ? (a.isPlayer ? [230, 30, 210] : [0, 220, 230]) : a.rgb;
  const ballR = minScale() * BALL_R_BASE;
  for (let i = segs.length - 1; i >= 0; i--) {
    let alpha;
    if (flat) {
      alpha = '0.50';
    } else {
      const t = 1 - i / segs.length;
      alpha = (0.08 + 0.42 * t).toFixed(2);
    }
    ctx.beginPath();
    ctx.arc(sx(segs[i].x), sy(segs[i].y), ballR, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
    ctx.fill();
  }
}

export function render() {
  updateTransform();
  const portrait = cv.height > cv.width;
  if (portrait) {
    ctx.save();
    ctx.translate(cv.width, 0);
    ctx.rotate(Math.PI / 2);
  }

  const W = _cw, H = _ch;
  const m = world.mode;

  if (m === States.IDLE) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (portrait) ctx.restore();
    return;
  }

  if (m === States.CAM_INIT || m === States.CAMERA || m === States.DETECT) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (world.prevEdgeReady && world.prevEdgeC) {
      ctx.globalAlpha = 0.88;
      drawEdge(world.prevEdgeC);
      ctx.globalAlpha = 1;
    }
    if (portrait) ctx.restore();
    return;
  }

  if (m === States.EMERGE) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    if (world.edgeOverlay) {
      ctx.globalAlpha = world.edgeFade * 0.88;
      drawEdge(world.edgeOverlay);
      ctx.globalAlpha = 1;
    } else if (world.prevEdgeC) {
      ctx.globalAlpha = world.edgeFade * 0.88;
      drawEdge(world.prevEdgeC);
      ctx.globalAlpha = 1;
    }

    ctx.globalCompositeOperation = 'screen';
    for (const a of world.agents) {
      if (a.alive) drawAgent(a, { flat: true });
    }
    ctx.globalCompositeOperation = 'source-over';
    if (portrait) ctx.restore();
    return;
  }

  // SIM — persistence trail
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, W, H);

  // Snakes first — screen-blend against near-black so brightness is consistent
  // regardless of whether the face overlay is visible
  ctx.globalCompositeOperation = 'screen';
  for (const a of world.agents) {
    if (a.alive) drawAgent(a);
  }
  ctx.globalCompositeOperation = 'source-over';

  // Face overlay on top: ghosted over snakes, fades 1→0 over RAMP_FRAMES
  if (world.edgeFade > 0) {
    const overlay = world.edgeOverlay || world.prevEdgeC;
    if (overlay) {
      ctx.globalAlpha = world.edgeFade * 0.45;
      drawEdge(overlay);
      ctx.globalAlpha = 1;
    }
  }

  // Food cells — alpha fades in the last FOOD_FADE_FRAMES of life.
  // 3 alpha buckets → 3 batched fills (cheaper than per-cell fillStyle).
  ctx.globalCompositeOperation = 'source-over';
  if (world.grid && world.foodAge) {
    const grid    = world.grid;
    const foodAge = world.foodAge;
    const sf      = world.simFrame;
    const fadeAt  = FOOD_ROT_FRAMES - FOOD_FADE_FRAMES; // frame age at which fade begins
    const ballR   = minScale() * BALL_R_BASE;
    const [dr, dg, db] = DEAD_RGB;
    const ALPHAS  = [0.85, 0.45, 0.15];
    const BOUNDS  = [fadeAt, fadeAt + FOOD_FADE_FRAMES * 0.5, FOOD_ROT_FRAMES];
    for (let b = 0; b < 3; b++) {
      const lo = b === 0 ? 0 : BOUNDS[b - 1];
      const hi = BOUNDS[b];
      ctx.fillStyle = `rgba(${dr},${dg},${db},${ALPHAS[b]})`;
      ctx.beginPath();
      for (let i = 0; i < grid.length; i++) {
        const v = grid[i];
        if (v <= 0 || (v & 1) !== 0) continue;
        const age = foodAge[i] > 0 ? sf - foodAge[i] : 0;
        if (age < lo || age >= hi) continue;
        const cx = sx((i % GW) * GRID), cy = sy(((i / GW) | 0) * GRID);
        ctx.moveTo(cx + ballR, cy);
        ctx.arc(cx, cy, ballR, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  // Dead-player head cell — pulsing orange (reincarnation marker)
  if (world.deadPlayerHeadIdx !== null && world.grid) {
    const idx = world.deadPlayerHeadIdx;
    const v = world.grid[idx];
    if (v > 0 && (v & 1) === 0) {
      const cx = sx((idx % GW) * GRID), cy = sy(((idx / GW) | 0) * GRID);
      const pulse = 0.55 + 0.4 * Math.sin(world.frameTick * 0.12);
      const ballR = minScale() * BALL_R_BASE * (1.4 + 0.5 * Math.sin(world.frameTick * 0.12));
      const [pr, pg, pb] = PLAYER_RGB_DEAD;
      ctx.fillStyle = `rgba(${pr},${pg},${pb},${pulse.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, ballR, 0, Math.PI * 2);
      ctx.fill();
    } else {
      world.deadPlayerHeadIdx = null;
    }
  }

  if (portrait) ctx.restore();
}
