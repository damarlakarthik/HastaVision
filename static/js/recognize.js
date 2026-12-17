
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
let previewStarted, firstHand, firstResult;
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

function cropToSnap(source, r) { snapCtx.clearRect(0, 0, 224, 224); snapCtx.drawImage(source, r.x, r.y, r.side, r.side, 0, 0, 224, 224); }
function stretchToSnap(img) { snapCtx.clearRect(0, 0, 224, 224); snapCtx.drawImage(img, 0, 0, 224, 224); }   // mirrors the training resize
const canvasBlob = (c) => new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));

let session = new AbortController();
function resetSession() {
  session.abort();
  session = new AbortController();
  inflight = false;
  document.dispatchEvent(new Event("recognitionreset"));
  return session.signal;
}

async function predictBlob(signal, blob, name = "frame.jpg") {
  const fd = new FormData(); fd.append("file", blob, name);
  const timeout = AbortSignal.timeout(15000);
  try {
    const r = await fetch("/api/predict", {
      method: "POST", body: fd, signal: AbortSignal.any([signal, timeout])
    });
    if (!r.ok) {
      let msg = "Prediction failed (" + r.status + ").";
      try { msg = (await r.json()).detail || msg; } catch {}
      throw new Error(msg);
    }
    return await r.json();
  } catch (error) {
    if (timeout.aborted) throw new Error("Recognition timed out. Please retry.");
    if (error instanceof TypeError) throw new Error("Cannot reach the server. Check your connection and retry.");
    throw error;
  }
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
  else { cls += " low"; text = "Low confidence · centre your hand in better light"; }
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
// Share the runtime, but only construct detectors for modes the user visits.
const runtime = (async () => {
  lmModule = await import(`${TASKS_URL}/vision_bundle.mjs`);
  return lmModule.FilesetResolver.forVisionTasks(`${TASKS_URL}/wasm`);
})();

async function makeDetector(runningMode, delegate) {
  const fileset = await runtime;
  return lmModule.HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: HAND_MODEL, delegate }, runningMode, numHands: 1,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}

let videoReady, imageReady, videoFailed = false;
function prepareTracking(tab) {
  const upload = tab === "upload";
  const ready = upload
    ? (imageReady ??= makeDetector("IMAGE", "CPU").then(detector => { lmImage = detector; }))
    : (videoReady ??= makeDetector("VIDEO", "GPU")
        .catch(() => makeDetector("VIDEO", "CPU"))
        .then(detector => { lmVideo = detector; }));
  const active = () => !$("#pane-" + tab).hidden;
  setStatus("", "Preparing hand tracking…");
  return ready.then(() => {
    if (active()) setStatus("ready", "Hand tracking: ready");
  }, error => {
    if (!upload) videoFailed = true;
    console.warn("Hand tracking unavailable:", error);
    if (active()) setStatus("off", upload ? "Using whole image" : "Using centre box");
  });
}

/* ---------- live camera ---------- */
async function startCamera() {
  notice("");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    notice("Camera access needs HTTPS (or localhost). Open the site over a secure address."); return;
  }
  const signal = resetSession();
  el.camBtn.disabled = true;
  el.camBtn.textContent = "Opening camera…";
  const started = performance.now();
  try {
    const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    if (signal.aborted) {
      camera.getTracks().forEach(track => track.stop());
      return;
    }
    stream = camera;
    el.video.srcObject = stream;
    await el.video.play();
    if (signal.aborted) return;
  } catch (e) {
    if (signal.aborted) return;
    stopCamera();
    notice(e.name === "NotAllowedError" ? "Camera permission was denied. Allow it in the browser address bar and try again."
      : "Could not open the camera: " + e.message);
    return;
  }
  el.camBtn.disabled = false;
  performance.measure("Camera startup", { start: started });
  previewStarted = performance.now();
  firstHand = firstResult = false;
  lastSent = -Infinity;
  el.overlay.width = el.video.videoWidth; el.overlay.height = el.video.videoHeight;
  $("#stage").style.aspectRatio = `${el.video.videoWidth} / ${el.video.videoHeight}`;
  el.camPlaceholder.hidden = true;
  el.camBtn.textContent = "Stop camera"; el.camBtn.classList.add("stop");
  ema = null; streak = { label: null, n: 0 }; lastSeen = performance.now(); lastVideoTime = -1;
  running = true;
  $("#stage").classList.add("scanning");
  showIdle("Looking for your hand…", "Hold one hand in front of the camera.");
  requestAnimationFrame(() => loop(signal));
}

function stopCamera() {
  resetSession();
  el.camBtn.disabled = false;
  running = false;
  $("#stage").classList.remove("scanning");
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; el.video.srcObject = null;
  el.overlay.getContext("2d").clearRect(0, 0, el.overlay.width, el.overlay.height);
  el.camPlaceholder.hidden = false;
  el.camBtn.textContent = "Start camera"; el.camBtn.classList.remove("stop");
  showIdle("Awaiting a mudra", "Start the camera or upload a photo to see the prediction.");
}

function loop(signal) {
  if (signal.aborted || !running) return;
  requestAnimationFrame(() => loop(signal));
  const v = el.video;
  if (v.readyState < 2 || v.currentTime === lastVideoTime) return;
  lastVideoTime = v.currentTime;

  const w = v.videoWidth, h = v.videoHeight, ctx = el.overlay.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  // Avoid sending background frames while the detector downloads.
  if (el.autoLive.checked && !lmVideo && !videoFailed) return;
  let handRect = null;
  if (lmVideo) {
    const res = lmVideo.detectForVideo(v, performance.now());
    const lm = res.landmarks && res.landmarks[0];
    if (lm) {
      handRect = squareFromLandmarks(lm, w, h);
      drawHand(ctx, lm, w, h);
      if (!firstHand) {
        performance.measure("Preview to first hand", { start: previewStarted });
        firstHand = true;
      }
    }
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
      const data = await predictBlob(signal, blob);
      if (signal.aborted) return;
      ema = smooth(ema, data.probs);
      render(ema, data.latency_ms, true);
      if (!firstResult) {
        performance.measure("First prediction including upload", { start: now });
        firstResult = true;
      }
      notice("");
    } catch (e) { if (!signal.aborted) notice(e.message); }
    finally { if (!signal.aborted) inflight = false; }
  }, "image/jpeg", 0.92);
}

/* ---------- upload ---------- */
async function handleFile(file, sample) {
  notice("");
  if (!sample && !file) return;
  const signal = resetSession();
  showIdle("Recognising…", "Checking your image.");
  el.upStage.hidden = true;
  el.upOverlay.width = 0;
  snapCtx.clearRect(0, 0, 224, 224);
  // Keep each decode and detector input independent from earlier selections.
  const img = el.upImg.cloneNode(false);
  img.removeAttribute("src");
  const autoCrop = el.autoUp.checked;
  let url;
  try {
    if (!sample && !file.type.startsWith("image/")) throw new Error("Please choose an image file.");
    if (sample) {
      const response = await fetch(sample, { signal });
      if (!response.ok) throw new Error("Sample unavailable. Try another photo.");
      file = await response.blob();
      if (signal.aborted) return;
    }
    url = URL.createObjectURL(file);
    img.src = url;
    await img.decode();
    if (signal.aborted) return;
    el.upImg.replaceWith(img);
    el.upImg = img;
    el.upStage.hidden = false;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    el.upOverlay.width = nw; el.upOverlay.height = nh;
    const ctx = el.upOverlay.getContext("2d"); ctx.clearRect(0, 0, nw, nh);

    let blob = file, cropped = false;
    if (autoCrop && !lmImage) {
      // The first upload can arrive while the detector is still loading.
      showIdle("Recognising…", "Preparing hand detection.");
      await Promise.race([prepareTracking("upload"), new Promise(resolve => setTimeout(resolve, 6000))]);
      if (signal.aborted) return;
      showIdle("Recognising…", "Checking your image.");
      if (!lmImage) notice("Hand detection unavailable. Using the whole image.");
    }
    if (autoCrop && lmImage) {
      const res = lmImage.detect(img);
      const lm = res.landmarks && res.landmarks[0];
      if (lm) {
        const rect = squareFromLandmarks(lm, nw, nh);
        drawHand(ctx, lm, nw, nh); drawBox(ctx, rect, false);
        cropToSnap(img, rect); blob = await canvasBlob(el.snap); cropped = true;
      } else notice("No hand was detected, so the whole image was classified instead.");
    }
    if (!cropped) stretchToSnap(img);

    if (signal.aborted) return;
    const data = await predictBlob(signal, blob, cropped ? "crop.jpg" : file.name || "upload.webp");
    if (signal.aborted) return;
    streak = { label: null, n: 0 };
    render(data.probs, data.latency_ms, false);
  } catch (e) {
    if (signal.aborted) return;
    showIdle("Try again", "Upload another image or retry.");
    notice(e.name === "EncodingError" ? "Cannot open this image. Try JPG or PNG." : e.message);
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/* ---------- wiring ---------- */
$("#samples")?.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (button) handleFile(null, button.dataset.src);
});
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  if (t.getAttribute("aria-selected") === "true") return;
  stopCamera();
  el.upStage.hidden = true;
  const tab = t.dataset.tab;
  document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
  $("#pane-live").hidden = tab !== "live"; $("#pane-upload").hidden = tab !== "upload";
  prepareTracking(tab);
  notice("");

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

if (!$("#pane-live").hidden) prepareTracking("live");
(async function init() {
  try { classes = await (await fetch("/api/classes")).json(); }
  catch { notice("Cannot reach the server. Is the backend running?"); }
})();

document.addEventListener("targetchange", () => {
  if (running) {
    resetSession();
    ema = null;
    streak = { label: null, n: 0 };
    const signal = session.signal;
    requestAnimationFrame(() => loop(signal));
  } else if (!$("#pane-upload").hidden) {
    resetSession();
    el.upStage.hidden = true;
  }
  notice("");
  showIdle("Awaiting a mudra", "Show the selected gesture or upload a photo.");
});
