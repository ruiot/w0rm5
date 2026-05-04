export const VERSION = 'v0.1.16';

// Processing-space dimensions (P = internal coordinate space, 480×360)
export const PW = 480, PH = 360;
export const PW2 = 240, PH2 = 180;

// Population caps
export const MAX_SPAWN = 3000;
export const MAX_SEGS  = 200;

// Grid movement — GRID is the pixel size of one cell/step
export const GRID        = 4;
export const TURN_PROB   = 0.18;
export const EDGE_TURN_P = 0.35;
export const DIRS = [[1,0],[0,1],[-1,0],[0,-1]];

// Speed ramp: snakes start at STEP_SLOW frames/step (1 step/s) and linearly
// accelerate to STEP_FAST over RAMP_FRAMES.  Face overlay fades over the same
// RAMP_FRAMES so the dissolution is synchronised with the acceleration.
export const STEP_SLOW   = 60;   // frames per step at t=0  (≈1 step/s @ 60fps)
export const STEP_FAST   = 8;    // frames per step at full speed (≈7.5 steps/s)
export const RAMP_FRAMES = 1800; // 30 s @ 60fps

// Collision grid dimensions (G = fine grid, one cell per GRID pixels)
export const GW = PW / GRID;  // 120 cells wide
export const GH = PH / GRID;  // 90 cells tall

// Hunter scan radius in grid cells (effective pixel radius = HUNT_RADIUS * GRID)
export const HUNT_RADIUS     = 5;
export const ATTACKER_RADIUS = 8;  // attackers scan wider for live bodies

// Body bead size
export const BALL_R_BASE = 1.5;
export const BALL_R_GROW = 0.003;

// EMERGE state — snakes frozen while face is shown at full opacity
export const EMERGE_FRAMES = 180;  // ~3s at 60fps

// "Ouch" flash duration when a snake is body-bitten (frames)
export const OUCH_FRAMES = 40;

// Food rot — cells vanish after ~1 min; last 15 s fades out
export const FOOD_ROT_FRAMES  = 3600;  // ~60 s at 60 fps
export const FOOD_FADE_FRAMES = 900;   // last 15 s fades alpha 0.85→0

// Swipe input
export const SWIPE_MIN_PX = 25;

// Colors
export const DEAD_RGB = [150, 28, 28];
export const PALETTE = [           // hunter / wanderer — greens
  [ 80, 220,  80],
  [100, 240,  60],
  [140, 255, 100],
  [ 60, 200, 100],
  [ 50, 230, 120],
  [120, 255,  80],
];
export const PLAYER_RGB_ALIVE = [255, 230,  50];
export const PLAYER_RGB_DEAD  = [255, 150,  30];

// State machine
export const States = {
  IDLE:     'IDLE',
  CAM_INIT: 'CAM_INIT',
  CAMERA:   'CAMERA',
  DETECT:   'DETECT',
  EMERGE:   'EMERGE',
  SIM:      'SIM',
};
