import { PW, PH, States } from './config.js?v=0.1.16';
import { world, setState, setLabel } from './state.js?v=0.1.16';

let vid, capC, capX;
let prevCapC, prevCapX;
let prevEdgeC, prevEdgeX, prevEdgePx;
let camStream = null;

export function initCamera() {
  vid  = document.getElementById('v');
  capC = document.getElementById('cap');
  capX = capC.getContext('2d', { willReadFrequently: true });

  prevCapC = document.createElement('canvas');
  prevCapC.width = PW; prevCapC.height = PH;
  prevCapX = prevCapC.getContext('2d', { willReadFrequently: true });

  prevEdgeC = document.createElement('canvas');
  prevEdgeC.width = PW; prevEdgeC.height = PH;
  prevEdgeX = prevEdgeC.getContext('2d');
  prevEdgePx = new ImageData(PW, PH);

  world.prevEdgeC = prevEdgeC;
}

function stopCamera() {
  if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; }
  vid.srcObject = null;
}

export async function startCamera() {
  if (world.mode === States.CAM_INIT) return;
  if (!setState(States.CAM_INIT, 'startCamera')) return;
  stopCamera();
  world.prevEdgeReady = false;
  world.edgeMap = null;
  world.angleMap = null;
  setLabel('…', true);
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    vid.srcObject = camStream;
    await vid.play();
    setState(States.CAMERA, 'streamReady');
    setLabel('tap to capture', true);
  } catch (e) {
    console.error('[camera] getUserMedia failed', e);
    world.lastError = `cam: ${e.message || e.name}`;
    setLabel('camera unavailable', true);
    setState(States.IDLE, 'camFailed');
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────
function coverCrop(sw, sh, dw, dh) {
  const scale = Math.max(dw/sw, dh/sh);
  const w = sw*scale, h = sh*scale;
  return [(dw-w)/2, (dh-h)/2, w, h];
}

// 3×3 Gaussian (σ≈1) — finer than 5×5, preserves delicate facial detail
const G3 = new Float32Array([1,2,1, 2,4,2, 1,2,1]);
function blur3(src, w, h) {
  const dst = new Float32Array(w * h);
  for (let y = 1; y < h-1; y++) {
    for (let x = 1; x < w-1; x++) {
      let v = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          v += G3[k++] * src[(y+dy)*w + (x+dx)];
      dst[y*w+x] = v / 16;
    }
  }
  return dst;
}

export function runCanny(imageData) {
  const { data, width: w, height: h } = imageData;
  const n = w * h;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++)
    gray[i] = 0.299*data[i*4] + 0.587*data[i*4+1] + 0.114*data[i*4+2];
  const bl = blur3(gray, w, h);
  const mag = new Float32Array(n);
  const ang = new Float32Array(n);
  let maxM = 0;
  for (let y = 1; y < h-1; y++) {
    for (let x = 1; x < w-1; x++) {
      const gx = -bl[(y-1)*w+(x-1)] + bl[(y-1)*w+(x+1)]
               - 2*bl[y*w+(x-1)]    + 2*bl[y*w+(x+1)]
               - bl[(y+1)*w+(x-1)]  + bl[(y+1)*w+(x+1)];
      const gy =  bl[(y-1)*w+(x-1)] + 2*bl[(y-1)*w+x] + bl[(y-1)*w+(x+1)]
               - bl[(y+1)*w+(x-1)] - 2*bl[(y+1)*w+x] - bl[(y+1)*w+(x+1)];
      const m = Math.sqrt(gx*gx + gy*gy);
      mag[y*w+x] = m; ang[y*w+x] = Math.atan2(gy, gx);
      if (m > maxM) maxM = m;
    }
  }
  if (maxM === 0) return { em: new Uint8Array(n), am: ang };
  const sup = new Float32Array(n);
  for (let y = 1; y < h-1; y++) {
    for (let x = 1; x < w-1; x++) {
      const m = mag[y*w+x]; if (!m) continue;
      const deg = ((ang[y*w+x]*180/Math.PI) % 180 + 180) % 180;
      let n1, n2;
      if      (deg < 22.5  || deg >= 157.5) { n1=mag[y*w+(x-1)];     n2=mag[y*w+(x+1)]; }
      else if (deg < 67.5)                  { n1=mag[(y-1)*w+(x+1)]; n2=mag[(y+1)*w+(x-1)]; }
      else if (deg < 112.5)                 { n1=mag[(y-1)*w+x];     n2=mag[(y+1)*w+x]; }
      else                                  { n1=mag[(y-1)*w+(x-1)]; n2=mag[(y+1)*w+(x+1)]; }
      sup[y*w+x] = (m >= n1 && m >= n2) ? m : 0;
    }
  }
  const lo = maxM * 0.06;
  const em = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (sup[i] >= lo) em[i] = 1;
  return { em, am: ang };
}

export function updateCamPreview() {
  if (!vid || vid.readyState < 2) return;
  const portrait = window.innerHeight > window.innerWidth;
  prevCapX.fillStyle = '#000';
  prevCapX.fillRect(0, 0, PW, PH);
  prevCapX.save();
  if (portrait) {
    const [dx, dy, dw, dh] = coverCrop(vid.videoWidth || 640, vid.videoHeight || 480, PH, PW);
    prevCapX.translate(0, PH); prevCapX.rotate(-Math.PI / 2);
    prevCapX.translate(PH, 0); prevCapX.scale(-1, 1);
    prevCapX.drawImage(vid, dx, dy, dw, dh);
  } else {
    const [dx, dy, dw, dh] = coverCrop(vid.videoWidth || 640, vid.videoHeight || 480, PW, PH);
    prevCapX.translate(PW, 0); prevCapX.scale(-1, 1);
    prevCapX.drawImage(vid, dx, dy, dw, dh);
  }
  prevCapX.restore();

  const { em } = runCanny(prevCapX.getImageData(0, 0, PW, PH));

  prevEdgePx.data.fill(0);
  const d = prevEdgePx.data;
  for (let i = 0; i < PW*PH; i++) {
    if (em[i]) { d[i*4]=80; d[i*4+1]=220; d[i*4+2]=80; d[i*4+3]=220; }
  }
  prevEdgeX.putImageData(prevEdgePx, 0, 0);
  world.prevEdgeReady = true;
}

// onSpawn(edgePixels) — called when capture succeeds; caller decides what to do
export function capture(onSpawn) {
  if (world.mode !== States.CAMERA) {
    console.warn('[camera] capture called outside CAMERA, mode=', world.mode);
    return;
  }
  if (!vid.videoWidth || !vid.videoHeight || vid.readyState < 2) {
    console.warn('[camera] capture: video not ready', { rs: vid.readyState, vw: vid.videoWidth });
    world.lastError = 'video not ready';
    return;
  }
  setLabel('', false);
  if (!setState(States.DETECT, 'capture')) return;

  requestAnimationFrame(() => {
    const vw = vid.videoWidth, vh = vid.videoHeight;
    if (!vw || !vh) {
      console.warn('[camera] capture: zero video dims');
      startCamera();
      return;
    }

    const portrait = window.innerHeight > window.innerWidth;
    // Run Canny at up to 2× game resolution for crisper overlay display
    const edgeW = Math.min(vw, 960);
    const edgeH = Math.round(edgeW * PH / PW);
    capC.width = edgeW; capC.height = edgeH;
    capX.fillStyle = '#000'; capX.fillRect(0, 0, edgeW, edgeH);
    capX.save();
    if (portrait) {
      // Pre-rotate 90° CCW — display rotation (90° CW) will make face upright
      const [dx, dy, dw, dh] = coverCrop(vw, vh, edgeH, edgeW);
      capX.translate(0, edgeH); capX.rotate(-Math.PI / 2);
      capX.translate(edgeH, 0); capX.scale(-1, 1);
      capX.drawImage(vid, dx, dy, dw, dh);
    } else {
      const [dx, dy, dw, dh] = coverCrop(vw, vh, edgeW, edgeH);
      capX.translate(edgeW, 0); capX.scale(-1, 1);
      capX.drawImage(vid, dx, dy, dw, dh);
    }
    capX.restore();

    const imgData = capX.getImageData(0, 0, edgeW, edgeH);
    stopCamera();

    const { em, am } = runCanny(imgData);

    // Downsample to PW×PH for game-logic lookups (edgeMap/angleMap)
    const emLow = new Uint8Array(PW * PH);
    const amLow = new Float32Array(PW * PH);
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) {
        const ey = Math.round(y * edgeH / PH);
        const ex = Math.round(x * edgeW / PW);
        emLow[y*PW+x] = em[ey*edgeW+ex];
        amLow[y*PW+x] = am[ey*edgeW+ex];
      }
    }
    world.edgeMap  = emLow;
    world.angleMap = amLow;

    // High-res overlay for display (drawEdge scales it to fit)
    const overlay = document.createElement('canvas');
    overlay.width = edgeW; overlay.height = edgeH;
    const oc = overlay.getContext('2d');
    const oid = new ImageData(edgeW, edgeH);
    const od = oid.data;
    for (let i = 0; i < edgeW*edgeH; i++)
      if (em[i]) { od[i*4]=120; od[i*4+1]=255; od[i*4+2]=120; od[i*4+3]=220; }
    oc.putImageData(oid, 0, 0);
    world.edgeOverlay = overlay;

    // Spawn pixels: map from high-res space back to PW×PH game space
    const px = [];
    for (let y = 0; y < edgeH; y++)
      for (let x = 0; x < edgeW; x++)
        if (em[y*edgeW+x]) {
          const gx = Math.round(x * PW / edgeW);
          const gy = Math.round(y * PH / edgeH);
          px.push({ x: gx, y: gy, a: am[y*edgeW+x] });
        }

    console.log('[camera] capture: detected', px.length, 'edge pixels');

    if (px.length < 50) {
      world.lastError = `only ${px.length} edges`;
      setLabel('no edges — tap to retry', true);
      startCamera();
      return;
    }

    onSpawn(px);
  });
}
