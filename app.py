"""HastaVision - FastAPI backend for the Bharatanatyam Asamyuta Hasta classifier.

Run locally:   uvicorn app:app --reload --port 8000
Open:          http://localhost:8000
"""
import io
import json
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

import numpy as np
import tensorflow as tf
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = Path(
    os.getenv("MODEL_PATH", BASE_DIR / "model" / "best_mudra_efficientnetb0_finetuned.keras")
)
CLASSES_PATH = BASE_DIR / "classes.json"
IMG_SIZE = (224, 224)            # same as IMG_SIZE in the training notebook
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
TOP_K = 5

state = {}
infer_lock = threading.Lock()    # Keras models are not guaranteed thread-safe


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not MODEL_PATH.exists():
        raise RuntimeError(
            f"Model file not found: {MODEL_PATH}\n"
            "Download best_mudra_efficientnetb0_finetuned.keras from your Kaggle "
            "notebook output and put it in the model/ folder."
        )
    classes = json.loads(CLASSES_PATH.read_text(encoding="utf-8"))
    model = tf.keras.models.load_model(MODEL_PATH, compile=False)

    n_out = model.output_shape[-1]
    if n_out != len(classes):
        raise RuntimeError(f"Model has {n_out} outputs but classes.json lists {len(classes)} classes.")

    model = tf.function(model, autograph=False)
    model(np.zeros((1, *IMG_SIZE, 3), dtype="float32"), training=False)   # warm-up
    state["model"], state["classes"] = model, classes
    print(f"Loaded {MODEL_PATH.name} with {n_out} classes")
    yield
    state.clear()


app = FastAPI(title="HastaVision", lifespan=lifespan)


def preprocess(data: bytes) -> np.ndarray:
    """Mirror the training pipeline: RGB -> bilinear resize to 224x224 -> float32 in 0..255.
    (EfficientNet has its own preprocessing layers inside the model, so no /255 here.)"""
    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="Could not read that file as an image.")
    arr = np.asarray(img, dtype=np.float32)
    arr = tf.image.resize(arr, IMG_SIZE, method="bilinear").numpy()
    return arr[None, ...]


@app.get("/api/health")
def health():
    return {"status": "ok", "classes": len(state.get("classes", []))}


@app.get("/api/classes")
def classes():
    return state["classes"]


@app.post("/api/predict")
def predict(file: UploadFile = File(...)):
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB.")
    x = preprocess(data)

    t0 = time.perf_counter()
    with infer_lock:
        probs = state["model"](x, training=False).numpy()[0]
    latency_ms = round((time.perf_counter() - t0) * 1000, 1)

    names = [c["name"] for c in state["classes"]]
    order = np.argsort(probs)[::-1][:TOP_K]
    return {
        "top": [{"label": names[i], "confidence": float(probs[i])} for i in order],
        "probs": [round(float(p), 5) for p in probs],   # full vector, used for live smoothing
        "latency_ms": latency_ms,
    }


# Frontend (must be mounted last so /api/* routes win)
app.mount("/", StaticFiles(directory=BASE_DIR / "static", html=True), name="static")
