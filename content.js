const SAMPLE_W = 320;
const LUMA = 22;
const MIN_SAMPLES = 6;
const MIN_HITS = 3;
const MIN_BAR = 1.5;
const MAX_CROP = 45;

function analyzeFrame(data, W, H) {
  const col = new Uint32Array(W);
  const row = new Uint32Array(H);
  let bright = 0;
  for (let y = 0; y < H; y++) {
    let i = y * W * 4;
    for (let x = 0; x < W; x++, i += 4) {
      const l = (data[i] + 2 * data[i + 1] + data[i + 2]) >> 2;
      if (l > LUMA) { col[x]++; row[y]++; bright++; }
    }
  }
  if (bright / (W * H) < 0.03) return null;
  return { col, row };
}

function computeEdges(colHits, rowHits, W, H) {
  let l = 0; while (l < W && colHits[l] < MIN_HITS) l++;
  let r = W - 1; while (r >= 0 && colHits[r] < MIN_HITS) r--;
  let t = 0; while (t < H && rowHits[t] < MIN_HITS) t++;
  let b = H - 1; while (b >= 0 && rowHits[b] < MIN_HITS) b--;
  if (l >= r || t >= b) return null;
  const clean = (p) => (p < MIN_BAR ? 0 : Math.min(p, MAX_CROP));
  return {
    left: +clean((l / W) * 100).toFixed(3),
    right: +clean(((W - 1 - r) / W) * 100).toFixed(3),
    top: +clean((t / H) * 100).toFixed(3),
    bottom: +clean(((H - 1 - b) / H) * 100).toFixed(3)
  };
}

function parseRatio(str) {
  if (!str) return null;
  str = String(str).trim().replace(",", ".");
  const m = str.match(/^(\d+(?:\.\d+)?)\s*[:\/xX]\s*(\d+(?:\.\d+)?)$/);
  const r = m ? parseFloat(m[1]) / parseFloat(m[2]) : parseFloat(str);
  return r > 0.1 && r < 10 ? r : null;
}

function ratioView(ratio, frame) {
  if (ratio < frame - 0.005) {
    const x = +(((1 - ratio / frame) / 2) * 100).toFixed(3);
    return { top: 0, right: x, bottom: 0, left: x };
  }
  if (ratio > frame + 0.005) {
    const y = +(((1 - frame / ratio) / 2) * 100).toFixed(3);
    return { top: y, right: 0, bottom: y, left: 0 };
  }
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

const DEFAULTS = {
  enabled: true,
  preset: "auto",
  custom: "",
  fallback: "none",
  fallbackCustom: "",
  hideWatermark: true,
  animate: true,
  performance: false,
  mono: false
};
let state = { ...DEFAULTS };

const DURATION = 450;

function animationsOn() {
  return state.animate && !state.performance;
}

function currentRatioText() {
  return state.preset === "custom" ? state.custom : state.preset;
}

function currentRatio() {
  if (state.preset === "stretch" || state.preset === "auto") return null;
  return parseRatio(currentRatioText());
}

function fallbackRatio() {
  if (state.fallback === "none") return null;
  return parseRatio(state.fallback === "custom" ? state.fallbackCustom : state.fallback);
}

function primaryVideo() {
  let best = null, bestArea = 0;
  for (const v of document.querySelectorAll("video")) {
    if (!v.videoWidth || !v.videoHeight) continue;
    const r = v.getBoundingClientRect();
    const area = r.width * r.height;
    if (area > bestArea) { bestArea = area; best = v; }
  }
  return best;
}

const autoStates = new WeakMap();
let canvas = null, ctx = null;

function videoKey(v) {
  return (v.videoWidth / v.videoHeight).toFixed(2);
}

function getAuto(v) {
  let s = autoStates.get(v);
  if (!s || s.key !== videoKey(v)) {
    s = { key: videoKey(v), samples: 0, colHits: null, rowHits: null, result: null, failed: false, notified: false };
    autoStates.set(v, s);
  }
  return s;
}

function sampleVideo(v) {
  const s = getAuto(v);
  if (s.failed || v.readyState < 2) return;
  if (v.paused && s.samples >= MIN_SAMPLES) return;

  const W = SAMPLE_W;
  const H = Math.max(1, Math.round((SAMPLE_W * v.videoHeight) / v.videoWidth));
  if (!canvas) {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }

  let data;
  try {
    ctx.drawImage(v, 0, 0, W, H);
    data = ctx.getImageData(0, 0, W, H).data;
  } catch (e) {
    s.failed = true;
    const fb = fallbackRatio();
    toast(fb
      ? "Auto-detect can't read this video. Using fallback ratio " + (state.fallback === "custom" ? state.fallbackCustom : state.fallback)
      : "Auto-detect can't read this video. Set a fallback ratio in the extension menu.");
    return;
  }

  const frame = analyzeFrame(data, W, H);
  if (!frame) return;

  if (!s.colHits || s.colHits.length !== W || s.rowHits.length !== H) {
    s.colHits = new Uint32Array(W);
    s.rowHits = new Uint32Array(H);
    s.samples = 0;
  }
  for (let x = 0; x < W; x++) s.colHits[x] += frame.col[x];
  for (let y = 0; y < H; y++) s.rowHits[y] += frame.row[y];
  s.samples++;

  if (s.samples >= MIN_SAMPLES) {
    s.result = computeEdges(s.colHits, s.rowHits, W, H);
    const r = s.result;
    if (r && !s.notified && (r.left || r.right || r.top || r.bottom)) {
      s.notified = true;
      toast("Auto: black bars removed");
    }
  }
}

function autoResult(v) {
  const s = autoStates.get(v);
  return s && s.key === videoKey(v) ? s.result : null;
}

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };
const SIDES = ["top", "right", "bottom", "left"];
let curView = { ...ZERO };
let targetView = { ...ZERO };
let anim = null;
let wantFake = false;

function isZero(v) { return SIDES.every((k) => Math.abs(v[k]) < 0.001); }
function sameView(a, b) { return SIDES.every((k) => Math.abs(a[k] - b[k]) < 0.01); }

function viewString(v) {
  return "inset(" + SIDES.map((k) => v[k].toFixed(3) + "%").join(" ") + ")";
}

function drawView() {
  document.documentElement.style.setProperty("--ev-view", viewString(curView));
}

function syncClasses() {
  document.documentElement.classList.toggle("ev-fake", wantFake || anim !== null || !isZero(curView));
}

function step(now) {
  if (!anim) return;
  const t = Math.min(1, (now - anim.start) / DURATION);
  const e = t * t * (3 - 2 * t);
  for (const k of SIDES) curView[k] = anim.from[k] + (anim.to[k] - anim.from[k]) * e;
  if (t >= 1) { curView = { ...anim.to }; anim = null; }
  drawView();
  syncClasses();
  if (anim) requestAnimationFrame(step);
}

function setTargetView(to) {
  if (sameView(to, targetView)) return;
  targetView = { ...to };
  if (!animationsOn()) {
    anim = null;
    curView = { ...to };
    drawView();
    syncClasses();
    return;
  }
  const startLoop = anim === null;
  anim = { from: { ...curView }, to: { ...to }, start: performance.now() };
  if (startLoop) requestAnimationFrame(step);
}

let animTimer = null;
function animateBox() {
  if (!animationsOn()) return;
  const root = document.documentElement;
  root.classList.add("ev-animate");
  clearTimeout(animTimer);
  animTimer = setTimeout(() => root.classList.remove("ev-animate"), DURATION + 250);
}

function stopAnimations() {
  anim = null;
  curView = { ...targetView };
  clearTimeout(animTimer);
  document.documentElement.classList.remove("ev-animate");
  drawView();
}

let audioCtx = null;
const audioNodes = new WeakMap();

function canRoute(el) {
  if (el.mediaKeys || el.srcObject || !el.currentSrc) return false;
  if (el.crossOrigin !== null) return true;
  try {
    const url = new URL(el.currentSrc, location.href);
    return url.protocol === "data:" || url.origin === location.origin;
  } catch (e) {
    return false;
  }
}

function connectAudio(node) {
  if (node.mono === state.mono) return;
  node.source.disconnect();
  node.mixer.disconnect();
  if (state.mono) {
    node.source.connect(node.mixer);
    node.mixer.connect(audioCtx.destination);
  } else {
    node.source.connect(audioCtx.destination);
  }
  node.mono = state.mono;
}

function applyMono(el) {
  const node = audioNodes.get(el);
  if (node) {
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    connectAudio(node);
    return;
  }
  if (!state.mono || el.paused || el.readyState < 3 || !canRoute(el)) return;
  try {
    if (!audioCtx) {
      audioCtx = new AudioContext();
      audioCtx.onstatechange = updateAudio;
    }
    if (audioCtx.state !== "running") {
      audioCtx.resume().catch(() => {});
      return;
    }
    const mixer = audioCtx.createGain();
    mixer.channelCount = 1;
    mixer.channelCountMode = "explicit";
    mixer.channelInterpretation = "speakers";
    const source = audioCtx.createMediaElementSource(el);
    const created = { source, mixer, mono: null };
    audioNodes.set(el, created);
    connectAudio(created);
  } catch (e) {
  }
}

function updateAudio() {
  document.querySelectorAll("video, audio").forEach(applyMono);
}

function update() {
  const root = document.documentElement;
  if (!root) return;
  root.classList.toggle("ev-nowm", !!state.hideWatermark);

  const auto = state.enabled && state.preset === "auto";
  const ratio = state.enabled ? currentRatio() : null;
  root.classList.toggle("ev-on", state.enabled);
  wantFake = auto || ratio !== null;

  let target = wantFake ? targetView : ZERO;
  if (wantFake) {
    const v = primaryVideo();
    if (v) {
      const frame = v.videoWidth / v.videoHeight;
      if (auto) {
        const r = autoResult(v);
        const s = autoStates.get(v);
        const fb = fallbackRatio();
        if (r) target = r;
        else if (s && s.failed && fb) target = ratioView(fb, frame);
        else target = ZERO;
      } else {
        target = ratioView(ratio, frame);
      }
    }
  }
  setTargetView(target);
  syncClasses();
}

function label() {
  if (state.preset === "auto") return "Auto (detect black bars)";
  if (state.preset === "stretch") return "Stretch to screen";
  const text = currentRatioText();
  return currentRatio() ? "Fake " + text : "Invalid custom ratio";
}

function toast(text) {
  const old = document.getElementById("ev-toast");
  if (old) old.remove();
  const el = document.createElement("div");
  el.id = "ev-toast";
  el.textContent = text;
  (document.fullscreenElement || document.documentElement).appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function toggleEnabled() {
  animateBox();
  state.enabled = !state.enabled;
  update();
  toast("goodbye blackbar: " + (state.enabled ? "ON — " + label() : "OFF"));
  try { chrome.storage.local.set({ enabled: state.enabled }); } catch (e) {}
}

chrome.storage.local.get(DEFAULTS, (data) => {
  state = { ...DEFAULTS, ...data };
  update();
  updateAudio();
});

chrome.storage.onChanged.addListener((changes) => {
  if ("enabled" in changes || "preset" in changes || "custom" in changes) animateBox();
  for (const key in changes) state[key] = changes[key].newValue;
  if (state.performance) stopAnimations();
  update();
  updateAudio();
});

window.addEventListener("keydown", (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyS") {
    e.preventDefault();
    toggleEnabled();
  }
}, true);

function forget(e) {
  if (e.target && e.target.tagName === "VIDEO") autoStates.delete(e.target);
}
document.addEventListener("emptied", forget, true);
document.addEventListener("loadstart", forget, true);

setInterval(() => {
  if (state.enabled && state.preset === "auto") {
    const v = primaryVideo();
    if (v) sampleVideo(v);
  }
  update();
  updateAudio();
}, 500);
document.addEventListener("playing", (e) => applyMono(e.target), true);
document.addEventListener("click", updateAudio, true);
document.addEventListener("keydown", updateAudio, true);
document.addEventListener("loadedmetadata", update, true);
document.addEventListener("fullscreenchange", update, true);

new MutationObserver(update).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["class"]
});
update();
