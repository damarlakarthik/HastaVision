
const $ = (s) => document.querySelector(s);
const TASKS_VER = "0.10.14";
const TASKS_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VER}`;
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const SEND_EVERY_MS = 250;     // live: at most ~4 predictions per second
const NO_HAND_RESET_MS = 1200; // live: clear the result after this long without a hand
const PAD = 0.35;              // extra margin around the detected hand when cropping

const el = {
  video: $("#video"), overlay: $("#overlay"), camBtn: $("#camBtn"), camPlaceholder: $("#camPlaceholder"),
  autoLive: $("#autoCrop"), autoUp: $("#autoCrop2"),
  drop: $("#drop"), file: $("#file"), upStage: $("#upStage"), upImg: $("#upImg"), upOverlay: $("#upOverlay"),
  notice: $("#notice"), status: $("#trackStatus"),
  idle: $("#idle"), idleTitle: $("#idleTitle"), idleMsg: $("#idleMsg"), body: $("#resultBody"),
  ring: $("#ring"), conf: $("#conf"), name: $("#name"), meaning: $("#meaning"), badge: $("#badge"),
  usage: $("#usage"), usageBox: $("#usageBox"), bars: $("#bars"), latency: $("#latency"), snap: $("#snap"),
};
const snapCtx = el.snap.getContext("2d");

let classes = [];                 // [{name, meaning, usage}] in model output order
let lmVideo = null, lmImage = null, lmModule = null;
let stream = null, running = false, inflight = false;
let lastSent = 0, lastVideoTime = -1, lastSeen = 0, ema = null, streak = { label: null, n: 0 };

/* ---------- helpers ---------- */
function notice(msg) { el.notice.textContent = msg; el.notice.hidden = !msg; }
function setStatus(kind, text) { el.status.className = "pill " + kind; el.status.querySelector("span").textContent = text; }
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

function showIdle(title, msg) {
  el.idleTitle.textContent = title; el.idleMsg.textContent = msg;
  el.idle.hidden = false; el.body.hidden = true;
}

function centerSquare(w, h) { const s = Math.min(w, h); return { x: (w - s) / 2, y: (h - s) / 2, side: s }; }

function squareFromLandmarks(lm, w, h) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of lm) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const cx = ((x0 + x1) / 2) * w, cy = ((y0 + y1) / 2) * h;
  const maxSide = Math.min(w, h);
  const side = clamp(Math.max((x1 - x0) * w, (y1 - y0) * h) * (1 + 2 * PAD), maxSide * 0.25, maxSide);
  return { x: clamp(cx - side / 2, 0, w - side), y: clamp(cy - side / 2, 0, h - side), side };
}

function drawHand(ctx, lm, w, h) {
  ctx.lineWidth = Math.max(2, w / 320); ctx.strokeStyle = "rgba(240,207,138,.9)"; ctx.fillStyle = "#d9a441";
  for (const c of lmModule.HandLandmarker.HAND_CONNECTIONS) {
    ctx.beginPath(); ctx.moveTo(lm[c.start].x * w, lm[c.start].y * h); ctx.lineTo(lm[c.end].x * w, lm[c.end].y * h); ctx.stroke();
  }
  for (const p of lm) { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, Math.max(3, w / 220), 0, Math.PI * 2); ctx.fill(); }
}

function drawBox(ctx, r, dashed) {
  ctx.save(); ctx.lineWidth = Math.max(2, r.side / 140); ctx.strokeStyle = dashed ? "rgba(247,236,216,.55)" : "#f7ecd8";
  if (dashed) ctx.setLineDash([12, 10]);
  ctx.strokeRect(r.x, r.y, r.side, r.side); ctx.restore();
}

function cropToSnap(source, r) { snapCtx.drawImage(source, r.x, r.y, r.side, r.side, 0, 0, 224, 224); }
function stretchToSnap(img) { snapCtx.drawImage(img, 0, 0, 224, 224); }   // mirrors the training resize
const canvasBlob = (c) => new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));

async function predictBlob(blob, name = "frame.jpg") {
  const fd = new FormData(); fd.append("file", blob, name);
  const r = await fetch("/api/predict", { method: "POST", body: fd });
  if (!r.ok) {
    let msg = "Prediction failed (" + r.status + ").";
    try { msg = (await r.json()).detail || msg; } catch {}
    throw new Error(msg);
  }
  return r.json();
}

const smooth = (prev, p) => (prev ? prev.map((v, i) => 0.55 * p[i] + 0.45 * v) : p.slice());

/* ---------- rendering ---------- */
function render(probs, latency, live) {
  const order = probs.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).slice(0, 5);
  const [p0, i0] = order[0];
  const info = classes[i0] || { name: "Class " + i0, meaning: "", usage: "" };
  document.dispatchEvent(new CustomEvent("prediction",{detail:{label:info.name,p:p0,live}}));
  const pct = Math.round(p0 * 100);

  el.idle.hidden = true; el.body.hidden = false; el.body.classList.remove("busy");
  el.ring.style.setProperty("--p", pct); el.conf.textContent = pct + "%";
  el.name.textContent = info.name; el.meaning.textContent = info.meaning;
  el.usage.textContent = info.usage; el.usageBox.hidden = !info.usage;

  if (streak.label === info.name) streak.n++; else streak = { label: info.name, n: 1 };
  let cls = "badge", text;
  if (p0 >= 0.75) text = live && streak.n >= 4 ? "High confidence · stable" : "High confidence";
  else if (p0 >= 0.5) { cls += " mid"; text = "Likely match"; }
  else { cls += " low"; text = "Low confidence · best guess"; }
  el.badge.className = cls; el.badge.textContent = text;

  // Keep each rank mounted so its bar can interpolate between predictions.
  order.forEach(([p, i], k) => {
    let row = el.bars.children[k];
    if (!row) {
      row = document.createElement("div");
      row.className = k ? "bar rest" : "bar";
      row.innerHTML = '<span></span><div class="track"><div class="fill"></div></div><span class="pct"></span>';
      el.bars.append(row);
    }
    row.firstElementChild.textContent = classes[i]?.name ?? "Class " + i;
    row.querySelector(".fill").style.width = (p * 100).toFixed(1) + "%";
    row.lastElementChild.textContent = Math.round(p * 100) + "%";
  });
  el.latency.textContent = latency != null ? `Server time ${Math.round(latency)} ms` + (live ? " · smoothed over recent frames" : "") : "";
}

/* ---------- hand tracking (MediaPipe Tasks, runs in the browser) ---------- */
async function initTracking() {
  try {
    lmModule = await import(`${TASKS_URL}/vision_bundle.mjs`);
    const fileset = await lmModule.FilesetResolver.forVisionTasks(`${TASKS_URL}/wasm`);
    const make = async (mode, delegate) => lmModule.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate }, runningMode: mode, numHands: 1,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try { lmVideo = await make("VIDEO", "GPU"); } catch { lmVideo = await make("VIDEO", "CPU"); }
    lmImage = await make("IMAGE", "CPU");
    setStatus("ready", "Hand tracking: ready");
  } catch (e) {
    console.warn("Hand tracking unavailable:", e);
    lmVideo = lmImage = null;
    setStatus("off", "Hand tracking unavailable · using centre box");
  }
}

/* ---------- live camera ---------- */
async function startCamera() {
  notice("");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    notice("Camera access needs HTTPS (or localhost). Open the site over a secure address."); return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    notice(e.name === "NotAllowedError" ? "Camera permission was denied. Allow it in the browser address bar and try again."
      : "Could not open the camera: " + e.message);
    return;
  }
  el.video.srcObject = stream; await el.video.play();
  el.overlay.width = el.video.videoWidth; el.overlay.height = el.video.videoHeight;
  $("#stage").style.aspectRatio = `${el.video.videoWidth} / ${el.video.videoHeight}`;
  el.camPlaceholder.hidden = true;
  el.camBtn.textContent = "Stop camera"; el.camBtn.classList.add("stop");
  ema = null; streak = { label: null, n: 0 }; lastSeen = performance.now(); lastVideoTime = -1;
  running = true;
  $("#stage").classList.add("scanning");
  showIdle("Looking for your hand…", "Hold one hand in front of the camera.");
  requestAnimationFrame(loop);
}

function stopCamera() {
  running = false;
  $("#stage").classList.remove("scanning");
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; el.video.srcObject = null;
  el.overlay.getContext("2d").clearRect(0, 0, el.overlay.width, el.overlay.height);
  el.camPlaceholder.hidden = false;
  el.camBtn.textContent = "Start camera"; el.camBtn.classList.remove("stop");
  showIdle("Awaiting a mudra", "Start the camera or upload a photo to see the prediction.");
}

function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  const v = el.video;
  if (v.readyState < 2 || v.currentTime === lastVideoTime) return;
  lastVideoTime = v.currentTime;

  const w = v.videoWidth, h = v.videoHeight, ctx = el.overlay.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  let handRect = null;
  if (lmVideo) {
    const res = lmVideo.detectForVideo(v, performance.now());
    const lm = res.landmarks && res.landmarks[0];
    if (lm) { handRect = squareFromLandmarks(lm, w, h); drawHand(ctx, lm, w, h); }
  }

  const tracking = el.autoLive.checked && lmVideo;
  let rect;
  if (tracking) { rect = handRect; if (rect) drawBox(ctx, rect, false); }
  else { rect = centerSquare(w, h); drawBox(ctx, rect, true); }

  const now = performance.now();
  if (!rect) {
    if (now - lastSeen > NO_HAND_RESET_MS) { ema = null; streak = { label: null, n: 0 }; showIdle("Looking for your hand…", "Hold one hand in front of the camera."); }
    return;
  }
  lastSeen = now;

  if (inflight || now - lastSent < SEND_EVERY_MS) return;
  inflight = true; lastSent = now;
  cropToSnap(v, rect);
  el.snap.toBlob(async (blob) => {
    try {
      const data = await predictBlob(blob);
      if (!running) return;
      ema = smooth(ema, data.probs);
      render(ema, data.latency_ms, true);
      notice("");
    } catch (e) { notice(e.message); }
    finally { inflight = false; }
  }, "image/jpeg", 0.92);
}

/* ---------- upload ---------- */
async function handleFile(file) {
  notice("");
  if (!file || !file.type.startsWith("image/")) { notice("Please choose an image file."); return; }
  const img = el.upImg;
  img.src = URL.createObjectURL(file);
  try { await img.decode(); } catch { notice("This image format cannot be opened by the browser. Try JPG or PNG."); return; }

  el.upStage.hidden = false;
  const nw = img.naturalWidth, nh = img.naturalHeight;
  el.upOverlay.width = nw; el.upOverlay.height = nh;
  const ctx = el.upOverlay.getContext("2d"); ctx.clearRect(0, 0, nw, nh);
  el.body.classList.add("busy");

  let blob = file, cropped = false;
  if (el.autoUp.checked && lmImage) {
    const res = lmImage.detect(img);
    const lm = res.landmarks && res.landmarks[0];
    if (lm) {
      const rect = squareFromLandmarks(lm, nw, nh);
      drawHand(ctx, lm, nw, nh); drawBox(ctx, rect, false);
      cropToSnap(img, rect); blob = await canvasBlob(el.snap); cropped = true;
    } else notice("No hand was detected, so the whole image was classified instead.");
  }
  if (!cropped) stretchToSnap(img);

  try {
    const data = await predictBlob(blob, file.name || "upload.jpg");
    streak = { label: null, n: 0 };
    render(data.probs, data.latency_ms, false);
  } catch (e) { notice(e.message); el.body.classList.remove("busy"); }
}

/* ---------- wiring ---------- */
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  const tab = t.dataset.tab;
  document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
  $("#pane-live").hidden = tab !== "live"; $("#pane-upload").hidden = tab !== "upload";
  notice("");
  if (tab !== "live" && running) stopCamera();
  if (tab === "upload" && el.upStage.hidden) showIdle("Awaiting a mudra", "Upload a photo of a hand to see the prediction.");
}));
if(location.hash==="#upload") document.getElementById("tab-upload").click();

el.camBtn.addEventListener("click", () => (running ? stopCamera() : startCamera()));
el.drop.addEventListener("click", () => el.file.click());
el.drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.file.click(); } });
el.file.addEventListener("change", () => { handleFile(el.file.files[0]); el.file.value = ""; });
["dragenter", "dragover"].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => el.drop.addEventListener(ev, (e) => { e.preventDefault(); el.drop.classList.remove("over"); }));
el.drop.addEventListener("drop", (e) => handleFile(e.dataTransfer.files[0]));
window.addEventListener("paste", (e) => {
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
  if (f && !$("#pane-upload").hidden) handleFile(f);
});
// keep the two "auto-crop" toggles in sync
el.autoLive.addEventListener("change", () => (el.autoUp.checked = el.autoLive.checked));
el.autoUp.addEventListener("change", () => (el.autoLive.checked = el.autoUp.checked));

(async function init() {
  try { classes = await (await fetch("/api/classes")).json(); }
  catch { notice("Cannot reach the server. Is the backend running?"); }
  initTracking();
})();
