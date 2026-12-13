# HastaVision

Explore 28 single-hand gestures (*Asamyuta Hastas*) in Bharatanatyam. Use a webcam or upload a photo to compare a pose against 27 gestures recognised by a fine-tuned EfficientNetB0 model.

<p align="center">
  <img src="docs/desktop.png" width="73%" alt="HastaVision desktop homepage with camera and upload controls">
  <img src="docs/mobile.png" width="21%" alt="HastaVision mobile homepage">
</p>

## Try a gesture

1. Open **Mudra Library** and search by name, meaning or use.
2. Select **Practice** to compare your pose with the reference. A match requires 75% confidence on one upload or four consecutive live predictions.
3. Use **Recognize** for a ranked prediction or **Quiz** for five photo questions.

**Why 27 predictions for 28 gestures?** Samdamsha involves repeatedly opening and closing the hand. It has no trained class. The library illustrates the movement with two stills, and practice and quiz omit it.

## Run locally

From the repository root, use Python 3.12 on Ubuntu or WSL. The trained checkpoint is included. No dataset download is needed for inference.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

If you manage Python with uv, replace the first command with `uv venv --python 3.12 --seed .venv`.

Open [HastaVision](http://localhost:8000), [API docs](http://localhost:8000/docs) or [health check](http://localhost:8000/api/health).

### Docker

```bash
docker build -t hastavision .
docker run --rm -p 127.0.0.1:8000:7860 hastavision
```

## How recognition works

```mermaid
flowchart TD
    A[Webcam frame] --> C{Hand tracking available and enabled?}
    B[Uploaded image] --> C
    C -->|Yes| D[MediaPipe hand crop]
    C -->|No| E[Centre box for camera or full upload]
    D --> F[FastAPI prediction endpoint]
    E --> F
    F --> G[RGB image at 224 × 224]
    G --> H[EfficientNetB0 on CPU]
    H --> I[27 scores and top five labels]
    I --> J[Browser feedback]
```

Camera access requires localhost or HTTPS and browser permission. MediaPipe downloads its scripts and model from external servers. Camera frames and uploaded images are sent to the FastAPI server for inference. The prediction endpoint processes them in memory.

| Endpoint | Purpose |
| --- | --- |
| GET /api/health | Check readiness and class count |
| GET /api/classes | Read labels in model order |
| POST /api/predict | Send a multipart image in the file field, up to 8 MB |

## Evaluation

The project report gives these results for the image-level test split of the [balanced Bharatanatyam Mudra dataset](https://www.kaggle.com/datasets/krithi9977/bharatanatyam-mudra-dataset-balanced).

| Top-1 accuracy | Top-3 accuracy | Macro F1 |
| ---: | ---: | ---: |
| 96.55% | 99.70% | 96.69% |

Performance on unseen dancers and live cameras remains unverified. The classifier always ranks the 27 known labels. In a test without hand tracking, it labelled the Pataka reference photo as Trishula with 95.1% confidence. Use the scores as practice feedback and check technique with a teacher.

## Development


- app.py, model/ and classes.json provide inference. Keep the 27 labels in model order.
- static/ contains Home, Recognize, Library, Practice, Quiz and About. CSS and JS are separate. The PNGs are the supplied originals.
- static/data/mudras.json uses traditional sequence numbers and zero-based model indices. Samdamsha has a null index. Its opening and closing cues use two existing photos. Quiz samples five unique supported gestures. Practice requires 75% model confidence for one upload or four consecutive live predictions. This is a learning aid. An incorrect or unrelated hand can still score highly.
- training/ contains reference scripts, independent of inference. For dataset.py set MUDRA_SOURCE and MUDRA_DESTINATION to separate dataset directories. No dataset or reproducible full training run is bundled.

## Sources

The About page gives the project report metrics and their limitations. See [The Mirror of Gesture](https://www.wisdomlib.org/hinduism/book/the-mirror-of-gesture/d/doc143269.html) and the [photo index](https://en.wikipedia.org/wiki/List_of_mudras_(dance)). Photo source URLs, authors and licence versions are in the JSON and individual entries. Resized WebP derivatives by original author Aruna retain [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Arpitha05 photographs are also cropped and brightened and retain [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The 27 photographs illustrate forms and are used as learning references.

## Browser checks

Run the server on port 8129 for tests. In a separate terminal install playwright, run `python -m playwright install chromium`, then `python tests/browser.py`. The smoke test uses a simulated camera and blocks external requests to exercise fallback mode.

