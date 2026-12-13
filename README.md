<div align="center">

# 🤚🏻️HastaVision
### Bharatanatyam Mudra Recognition & Interactive Practice

[![Live Demo](https://img.shields.io/badge/Demo-Live%20Application-orange?style=for-the-badge&logo=render&logoColor=white)](https://hastavision.onrender.com)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-FF6F00?style=for-the-badge&logo=tensorflow&logoColor=white)](https://www.tensorflow.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-0078D4?style=for-the-badge&logo=google&logoColor=white)](https://developers.google.com/mediapipe)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

<br/>

**HastaVision** helps you learn the 28 single-hand gestures (*Asamyuta Hastas*) of Bharatanatyam. Explore their meanings, test yourself with a quiz, or practise with a webcam or photo. MediaPipe locates your hand in the browser, and a fine-tuned EfficientNetB0 model recognises 27 gestures. The library illustrates Samdamsha as a movement.

[Explore Live App ↗](https://hastavision.onrender.com/) • [Mudra Library](https://hastavision.onrender.com/library.html) • [API Docs](https://hastavision.onrender.com/docs) • [Report Issue](https://github.com/damarlakarthik/HastaVision/issues)

</div>

<p align="center">
  <img src="docs/desktop.png" width="73%" alt="Desktop homepage with Nataraja beside the camera and upload controls">
  <img src="docs/mobile.png" width="21%" alt="Mobile homepage with the portrait artwork above the controls">
</p>

> **First visit** — The free Render service sleeps after 15 minutes of inactivity. Allow a minute or two for the server to restart and load the model. Check [service health](https://hastavision.onrender.com/api/health) if the app is slow to open.

## Explore the application

| Page | What you can do |
| --- | --- |
| [Home](https://hastavision.onrender.com/) | Choose live camera or image upload on desktop or mobile. |
| [Recognize](https://hastavision.onrender.com/recognize.html) | See the top five predictions, confidence scores and uses of the leading gesture. |
| [Mudra Library](https://hastavision.onrender.com/library.html) | Search by name, meaning or application. Open a gesture for formation instructions, significance and photo credits. |
| [Practice](https://hastavision.onrender.com/practice.html) | Choose a target, compare your pose with the reference and receive feedback. |
| [Quiz](https://hastavision.onrender.com/quiz.html) | Identify five randomly selected gestures and review feedback after each answer. |
| [About](https://hastavision.onrender.com/about.html) | Review the recognition pipeline, evaluation results and sources. |

### Try a first practice session

Open [Pataka practice](https://hastavision.onrender.com/practice.html?id=1). Hold your four fingers together, fold the thumb slightly and keep the full hand inside the frame. Allow camera access or upload a photograph. A match requires the target to rank first with at least 75% confidence on one upload or four consecutive live predictions.

**Why 28 gestures and 27 predictions?** Samdamsha involves repeatedly gathering and reopening the fingers. The model has no Samdamsha class. The library uses photographs of Padmakosha and Mukula as movement cues. Practice and Quiz use the other 27 gestures.

## How recognition works

```mermaid
flowchart TD
    A[Webcam frame] --> C{Hand landmarks available and crop enabled?}
    B[Uploaded image] --> C
    C -->|Yes| D[Crop around the hand]
    C -->|No| E[Centre square for camera or full upload]
    D --> F[FastAPI prediction endpoint]
    E --> F
    F --> G[Resize RGB input to 224 × 224]
    G --> H[EfficientNetB0 on CPU]
    H --> I[27 class scores]
    I --> J[Top five predictions]
    I --> K[Practice feedback]
```

- **Browser** — HTML, CSS and JavaScript handle the interface. MediaPipe detects hand landmarks locally for optional cropping. Live predictions are smoothed across frames.
- **Server** — FastAPI loads the Keras checkpoint once per process, checks the output count against the labels and runs a warm-up prediction before serving requests.
- **Model** — TensorFlow uses bilinear resizing and float32 RGB values in the 0–255 range. The model includes its own rescaling layer.
- **Privacy** — Recognition sends images or camera frames to the FastAPI server. The prediction handler processes them in memory. MediaPipe downloads scripts and model assets from external servers.

## Model and evaluation

The project used the [balanced Bharatanatyam Mudra dataset](https://www.kaggle.com/datasets/krithi9977/bharatanatyam-mudra-dataset-balanced). Training began with a frozen EfficientNetB0 backbone, followed by fine-tuning the upper layers with batch normalisation frozen.

| Metric | Reported test result |
| --- | ---: |
| Top-1 accuracy | 96.55% |
| Top-3 accuracy | 99.70% |
| Macro precision | 96.86% |
| Macro recall | 96.59% |
| Macro F1 | 96.69% |

These figures come from the project report’s **image-level test split**. Performance on previously unseen dancers and live camera feeds has yet to be measured separately.

The model always ranks its 27 labels, even for an unfamiliar pose. In one deployed API test, the uncropped Pataka reference photo received a 95.1% score for Trishula. A high score can still be wrong. Use the app for practice and consult a teacher for technique.

## Run locally

Use Python 3.12 on Ubuntu or WSL. The repository includes the trained checkpoint, so inference requires no training data.

```bash
git clone https://github.com/damarlakarthik/HastaVision.git
cd HastaVision
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

If you use uv, replace the virtual environment creation step with `uv venv --python 3.12 --seed .venv`. Open [the local app](http://localhost:8000) or [Swagger UI](http://localhost:8000/docs). A camera requires browser permission and HTTPS or localhost.

### Docker

Run these commands from the repository root with Docker installed.

```bash
docker build -t hastavision .
docker run --rm -p 127.0.0.1:8000:7860 hastavision
```

The container listens on port 7860. The local mapping exposes it at [localhost:8000](http://localhost:8000).

## API reference

| Method | Endpoint | Response |
| --- | --- | --- |
| GET | [/api/health](https://hastavision.onrender.com/api/health) | Service status and loaded class count |
| GET | [/api/classes](https://hastavision.onrender.com/api/classes) | Ordered class names, meanings and uses |
| POST | [/api/predict](https://hastavision.onrender.com/docs) | Five ranked labels, all 27 probabilities and server inference time in milliseconds |

With the local server running, try a bundled reference photo from the project root.

```bash
curl -sS http://localhost:8000/api/health
curl -sS -F "file=@static/photos/1.webp" http://localhost:8000/api/predict
```

The multipart field is named `file`. Images over 8 MB return HTTP 413. Unreadable images return HTTP 400. Direct API calls bypass browser hand cropping. The reported latency excludes network transfer.

## Repository guide

| Path | Purpose |
| --- | --- |
| [app.py](app.py) | FastAPI lifecycle, preprocessing, inference and static file serving |
| [classes.json](classes.json) | Model labels in output order. Preserve this ordering. |
| [model/](model/) | Fine-tuned Keras checkpoint. Set `MODEL_PATH` to use a compatible replacement. |
| [static/](static/) | Six pages, styles, scripts, backgrounds and photographs |
| [static/data/mudras.json](static/data/mudras.json) | Gesture descriptions, photo attribution and mapping from traditional order to model indices |
| [training/](training/) | Reference scripts for dataset organisation and model development |
| [tests/browser.py](tests/browser.py) | Chromium smoke tests using a simulated camera |
| [Dockerfile](Dockerfile) · [requirements.txt](requirements.txt) | Container startup and pinned dependencies |

The training directory does not include the full dataset or a complete reproducible training run. The dataset preparation script expects separate `MUDRA_SOURCE` and `MUDRA_DESTINATION` directories.

## Browser tests

Start the server on the port used by the test script.

```bash
python -m uvicorn app:app --port 8129
```

In another terminal, activate the same virtual environment and run the tests from the project root.

```bash
source .venv/bin/activate
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

The smoke test exercises phone and desktop layouts, search, quiz navigation, image upload and simulated camera controls. It blocks external requests to exercise fallback behaviour. Physical webcam accuracy requires separate testing.

## Deployment

The [live service](https://hastavision.onrender.com/) runs on Render using Docker in Singapore. The frontend and API share one origin. Render tracks the `main` branch and rebuilds on push when automatic deployment is enabled.

For a separate deployment, create a Docker web service from the repository root, keep the Dockerfile start command and set the health check to `/api/health`. Check [Render’s free service limits](https://render.com/docs/free) before choosing an instance.

## Planned improvements

- Measure accuracy on participants excluded from training and compare cropped and uncropped inputs.
- Evaluate rejection of unknown gestures and reduce live prediction latency.
- Verify reference poses with a Bharatanatyam practitioner and standardise the photography.
- Explore sequence-based recognition for Samdamsha.

## Credits and references

Developed as a CSE4006 Deep Learning project at VIT-AP University. [Repository](https://github.com/damarlakarthik/HastaVision) · [Report an issue](https://github.com/damarlakarthik/HastaVision/issues)

- **Gesture references** — [The Mirror of Gesture](https://www.wisdomlib.org/hinduism/book/the-mirror-of-gesture/d/doc143269.html) and the [photograph index](https://en.wikipedia.org/wiki/List_of_mudras_(dance)). Names and usage vary across teaching traditions.
- **Dataset resources** — [Balanced dataset on Kaggle](https://www.kaggle.com/datasets/krithi9977/bharatanatyam-mudra-dataset-balanced) and [Jisha Raj R’s original collection](https://github.com/jisharajr/Bharatanatyam-Mudra-Dataset).
- **Library photographs** — Aruna’s photographs were resized and converted to WebP under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Arpitha05’s photographs were also cropped and brightened under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each derivative retains its original licence. Individual source links appear in the [gesture database](static/data/mudras.json) and library entries.

## License

HastaVision’s original code and documentation are available under the [MIT License](LICENSE). Third-party code, datasets and photographs retain their respective licences. See [Credits and references](#credits-and-references) for photo attribution and reuse terms.
