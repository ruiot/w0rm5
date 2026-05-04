import { States, SWIPE_MIN_PX } from './config.js?v=0.1.16';
import { world, setState, setLabel, initState, updateHud } from './state.js?v=0.1.16';
import { initCamera, startCamera, capture, updateCamPreview } from './camera.js?v=0.1.16';
import { initSimulation, spawnAgents, simStep, emergeStep } from './simulation.js?v=0.1.16';
import { initRender, render } from './render.js?v=0.1.16';

function spawnAndStart(px) {
  spawnAgents(px);
  setState(States.EMERGE, 'spawned');
  setLabel('', false);
}

function handleTap() {
  const m = world.mode;
  if      (m === States.IDLE)                                  startCamera();
  else if (m === States.CAMERA)                                capture(spawnAndStart);
  else if (m === States.SIM && world.endgame)                  startCamera();
  // CAM_INIT / DETECT / EMERGE — taps ignored
}

function setSwipeDir(dir) {
  const player = world.agents.find(a => a.isPlayer && a.alive);
  if (!player) return;
  const back = (player.dir + 2) % 4;
  if (dir === back) return; // fast-reject obvious U-turn at enqueue time
  if (player.dirQueue.length < 3) player.dirQueue.push(dir);
  player.autopilot = false;
}

let restartBtn = null;

function tick() {
  world.frameTick++;
  try {
    if (world.mode === States.CAMERA) {
      if (world.frameTick % 6 === 0) updateCamPreview();
    }
    if (world.mode === States.EMERGE) emergeStep();
    if (world.mode === States.SIM)    simStep();
    render();
  } catch (e) {
    world.lastError = `${e.name}: ${e.message}`.slice(0, 80);
    console.error('[tick]', e);
  }
  if (restartBtn) {
    restartBtn.style.display =
      (world.mode === States.SIM && world.endgame) ? 'block' : 'none';
  }
  updateHud();
  requestAnimationFrame(tick);
}

function bindInput() {
  let tMoved = false, tStartTime = 0;
  let tStartX = 0, tStartY = 0, tEndX = 0, tEndY = 0;

  document.addEventListener('touchstart', e => {
    e.preventDefault();
    tMoved = false;
    tStartTime = Date.now();
    const t = e.touches[0];
    tStartX = tEndX = t.clientX;
    tStartY = tEndY = t.clientY;
  }, { passive: false });

  document.addEventListener('touchmove', e => {
    tMoved = true;
    const t = e.touches[0];
    tEndX = t.clientX;
    tEndY = t.clientY;
  }, { passive: true });

  document.addEventListener('touchend', e => {
    e.preventDefault();
    if (!tMoved) {
      if (Date.now() - tStartTime >= 600) {
        const hud = document.getElementById('hud');
        hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
      } else {
        handleTap();
      }
    } else {
      const dx = tEndX - tStartX, dy = tEndY - tStartY;
      if (Math.abs(dx) >= SWIPE_MIN_PX || Math.abs(dy) >= SWIPE_MIN_PX) {
        let dir = Math.abs(dx) >= Math.abs(dy)
          ? (dx > 0 ? 0 : 2)
          : (dy > 0 ? 1 : 3);
        if (window.innerHeight > window.innerWidth) dir = (dir + 3) % 4;
        setSwipeDir(dir);
      }
    }
  }, { passive: false });

  document.addEventListener('keydown', e => {
    if (e.key === ' ' || e.key === 'Enter') handleTap();
    if (e.key === 'h' || e.key === 'H') {
      const hud = document.getElementById('hud');
      hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
    }
    if (e.key === 'ArrowRight') setSwipeDir(0);
    if (e.key === 'ArrowDown')  setSwipeDir(1);
    if (e.key === 'ArrowLeft')  setSwipeDir(2);
    if (e.key === 'ArrowUp')    setSwipeDir(3);
  });

  document.getElementById('c').addEventListener('click', handleTap);

  restartBtn = document.getElementById('restart-btn');
  if (restartBtn) {
    restartBtn.addEventListener('click', () => { world.endgame = false; startCamera(); });
    restartBtn.addEventListener('touchend', e => {
      e.preventDefault();
      world.endgame = false;
      startCamera();
    }, { passive: false });
  }
}

// ── boot ──────────────────────────────────────────────────────────────────────
initState();
initCamera();
initSimulation();
initRender();
bindInput();
setLabel('tap to begin', true);
window.world = world;
console.log('[main] init complete', new Date().toISOString());
requestAnimationFrame(tick);
