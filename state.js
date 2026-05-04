import { States, VERSION } from './config.js?v=0.1.16';

// ── Single source of truth ────────────────────────────────────────────────────
export const world = {
  mode: States.IDLE,

  // Edge data (written by camera.js)
  edgeMap:        null,
  angleMap:       null,
  edgeOverlay:    null,
  prevEdgeC:      null,
  prevEdgeReady:  false,

  // Agents (written by simulation.js)
  agents:      [],
  aliveCount:  0,
  nAgents0:    0,

  // Persistent collision/food grid (written by simulation.js)
  grid:    null,
  foodAge: null,  // Int32Array(GW*GH) — simFrame when cell became food; 0 = not food

  // Player + reincarnation
  deadPlayerHeadIdx: null,

  // Counters
  simFrame:    0,
  emergeFrame: 0,
  edgeFade:    0,
  frameTick:   0,

  // SIM end-state (lone survivor; simulation keeps running)
  endgame: false,

  // Debug
  lastError: null,
};

// ── Allowed transitions ───────────────────────────────────────────────────────
const TRANSITIONS = {
  IDLE:     ['CAM_INIT'],
  CAM_INIT: ['CAMERA', 'IDLE'],
  CAMERA:   ['DETECT', 'CAM_INIT', 'IDLE'],
  DETECT:   ['EMERGE', 'CAMERA', 'IDLE'],
  EMERGE:   ['SIM', 'IDLE', 'CAM_INIT'],
  SIM:      ['IDLE', 'CAM_INIT'],
};

const transitionLog = [];
let hudEl = null;
let lblEl = null;

export function initState() {
  hudEl = document.getElementById('hud');
  lblEl = document.getElementById('lbl');
}

export function setState(newMode, reason = '') {
  const oldMode = world.mode;
  if (oldMode === newMode) return true;
  const allowed = TRANSITIONS[oldMode] || [];
  if (!allowed.includes(newMode)) {
    const msg = `INVALID ${oldMode}→${newMode}`;
    console.error('[state]', msg, reason);
    world.lastError = msg;
    return false;
  }
  world.mode = newMode;
  const entry = `${oldMode}→${newMode}` + (reason ? ` (${reason})` : '');
  transitionLog.push(entry);
  if (transitionLog.length > 6) transitionLog.shift();
  console.log('[state]', entry);
  return true;
}

export function setLabel(text, visible = true) {
  if (!lblEl) return;
  lblEl.textContent = text;
  lblEl.style.opacity = visible ? '1' : '0';
}

export function updateHud() {
  if (!hudEl) return;
  const lines = [
    `${VERSION}  mode:  ${world.mode}`,
    `alive: ${world.aliveCount} / ${world.nAgents0}`,
    `tick:  ${world.frameTick}  sim:${world.simFrame}` +
      (world.mode === States.EMERGE ? `  (emerge ${world.emergeFrame})` : '') +
      (world.endgame ? '  [endgame]' : ''),
    `edge:  ${world.prevEdgeReady ? 'preview' : '-'}  ${world.edgeMap ? 'captured' : '-'}`,
    `player: ${playerStatus()}`,
    '',
    'recent:',
    ...transitionLog.slice(-4).map(e => `  ${e}`),
  ];
  if (world.lastError) lines.push('', `ERR: ${world.lastError}`);
  hudEl.textContent = lines.join('\n');
}

function playerStatus() {
  const p = world.agents.find(a => a.isPlayer && a.alive);
  if (p) return `${p.autopilot ? 'auto' : 'manual'} L=${p.segs.length}`;
  if (world.deadPlayerHeadIdx !== null) return 'dead (awaiting reincarnation)';
  return '-';
}
