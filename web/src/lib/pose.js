// On-device pose tracking for counting push-ups and pull-ups.
// Loaded only when someone records one of those, so other screens stay light.
// Everything runs in the browser; no video leaves the phone for this.
import { createRepCounter } from '@shared/repcount.js';

// The WebAssembly runtime is served by Fitbet itself (copied in at build time).
const WASM_PATH = '/mediapipe';
// Google's lite pose model, about 5 MB, cached by the app after the first download.
export const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let loading = null;

export function loadPose() {
  loading ||= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(WASM_PATH);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      return await PoseLandmarker.createFromOptions(files, options('GPU'));
    } catch {
      return PoseLandmarker.createFromOptions(files, options('CPU'));
    }
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

// Arms and shoulders, drawn over the video so you can see what's being tracked.
const BONES = [
  [11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24],
];
const JOINTS = [11, 12, 13, 14, 15, 16];

/**
 * Watches a <video> element and counts reps. Call start() when recording
 * begins and stop() when it ends. onUpdate gets { count, tracking }.
 */
export class PoseCounter {
  constructor(landmarker, exercise, { video, canvas, onUpdate, mirrored = false }) {
    this.landmarker = landmarker;
    this.counter = createRepCounter(exercise);
    this.video = video;
    this.canvas = canvas;
    this.onUpdate = onUpdate;
    this.mirrored = mirrored;
    this.running = false;
    this.lastTime = -1;
  }

  start() {
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.frame();
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  frame() {
    const v = this.video;
    if (v.readyState < 2 || v.currentTime === this.lastTime) return;
    const now = performance.now();
    if (now - (this.lastRun || 0) < 60) return; // about 15 checks a second is plenty
    this.lastRun = now;
    this.lastTime = v.currentTime;
    let result;
    try {
      result = this.landmarker.detectForVideo(v, now);
    } catch {
      return;
    }
    const lm = result?.landmarks?.[0];
    const state = this.counter.update(lm, now);
    this.draw(lm);
    this.onUpdate?.(state);
  }

  draw(lm) {
    const c = this.canvas;
    if (!c) return;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = c.clientHeight * devicePixelRatio);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (!lm) return;
    // Match the video's object-fit: cover crop.
    const vw = this.video.videoWidth || 1;
    const vh = this.video.videoHeight || 1;
    const scale = Math.max(w / vw, h / vh);
    const ox = (w - vw * scale) / 2;
    const oy = (h - vh * scale) / 2;
    const pt = (p) => [this.mirrored ? w - (ox + p.x * vw * scale) : ox + p.x * vw * scale, oy + p.y * vh * scale];
    ctx.lineCap = 'round';
    ctx.lineWidth = 4 * devicePixelRatio;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.shadowColor = 'rgba(36,89,224,0.9)';
    ctx.shadowBlur = 12 * devicePixelRatio;
    for (const [a, b] of BONES) {
      if ((lm[a].visibility ?? 1) < 0.5 || (lm[b].visibility ?? 1) < 0.5) continue;
      ctx.beginPath();
      ctx.moveTo(...pt(lm[a]));
      ctx.lineTo(...pt(lm[b]));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    for (const j of JOINTS) {
      if ((lm[j].visibility ?? 1) < 0.5) continue;
      ctx.beginPath();
      ctx.arc(...pt(lm[j]), 5 * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.canvas?.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    return this.counter.count;
  }
}
