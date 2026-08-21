"""
Lavonsia ECG Inference API.

Standalone microservice that classifies ECG plot images into one of 5
categories (normal / MI / ST-T change / conduction disturbance /
hypertrophy) and can render a simple probability visualization. It sits
alongside the main Node.js backend (see ../server.js) rather than
replacing it -- server.js proxies to this service at
POST /api/ecg/analyze so the frontend only ever talks to one backend.

Run:
    cd ecg-api
    pip install -r requirements.txt --break-system-packages
    uvicorn main:app --reload --port 8001

IMPORTANT / HONESTY NOTE: the bundled model is trained from scratch on
~1000 curated images and currently performs at chance level on held-out
data (~20% accuracy across 5 classes). See ai-model/MODEL_CARD.md for
the full explanation (likely dataset/rendering leakage + resolution
limits) and what real deployment would require. This service is wired
correctly end-to-end (verified with tests/test_ecg_inference.py) but its
predictions should NOT be treated as clinically meaningful yet -- the
UI and API responses say so explicitly via `disclaimer` /
`model_reliability` fields.
"""

import base64
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

from services.predictor import ECGPredictor

DISCLAIMER = (
    "Educational simulator only. This ECG classifier is trained on a small "
    "curated dataset and currently performs at approximately chance level "
    "on held-out data. Do not use for real diagnostic decisions."
)

app = FastAPI(
    title="Lavonsia ECG AI API",
    description="ECG classification inference service for Lavonsia.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # standalone dev microservice; tighten in production
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ECGPathRequest(BaseModel):
    record_path: str


class ECGBase64Request(BaseModel):
    image_base64: str
    include_visualization: bool = False


predictor: ECGPredictor | None = None
load_error: str | None = None


@app.on_event("startup")
def load_predictor():
    global predictor, load_error
    try:
        predictor = ECGPredictor()
        print("Lavonsia ECG model loaded successfully.")
    except Exception as exc:  # pragma: no cover - startup diagnostics
        load_error = str(exc)
        print("WARNING: ECG model could not be loaded:")
        print(exc)


@app.get("/")
def root():
    return {"service": "Lavonsia ECG AI", "status": "running", "disclaimer": DISCLAIMER}


@app.get("/health")
def health():
    return {
        "status": "ok" if predictor is not None else "degraded",
        "model_loaded": predictor is not None,
        "load_error": load_error,
    }


@app.post("/predict")
def predict_by_path(request: ECGPathRequest):
    """Predict from a server-local file path (dev/testing convenience)."""
    _require_predictor()

    record_path = Path(request.record_path)
    if not record_path.exists():
        raise HTTPException(status_code=404, detail=f"ECG image not found: {record_path}")

    try:
        result = predictor.predict_path(str(record_path))
        return {"success": True, "result": result, "disclaimer": DISCLAIMER}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/predict-image")
def predict_by_base64(request: ECGBase64Request):
    """
    Predict from a base64-encoded image. This is what the Node backend
    proxy route (/api/ecg/analyze) calls, since forwarding a data: URL
    as JSON is far simpler than streaming multipart uploads through the
    dependency-free Node http server.
    """
    _require_predictor()

    try:
        result = predictor.predict_base64(request.image_base64)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read image: {exc}")

    response = {"success": True, "result": result, "disclaimer": DISCLAIMER}

    if request.include_visualization:
        try:
            image_bytes = base64.b64decode(
                request.image_base64.split(",", 1)[-1]
            )
            viz_bytes = predictor.render_visualization(image_bytes, result=result)
            response["visualization_base64"] = base64.b64encode(viz_bytes).decode("ascii")
        except Exception as exc:  # visualization is best-effort
            response["visualization_error"] = str(exc)

    return response


@app.post("/predict-upload")
async def predict_by_upload(file: UploadFile = File(...)):
    """Predict from a multipart file upload (useful for curl / Swagger UI testing)."""
    _require_predictor()

    contents = await file.read()
    try:
        result = predictor.predict_bytes(contents)
        return {"success": True, "result": result, "disclaimer": DISCLAIMER}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read image: {exc}")


@app.post("/visualize")
async def visualize(file: UploadFile = File(...)):
    """Return a PNG: the ECG image alongside a probability bar chart."""
    _require_predictor()

    contents = await file.read()
    try:
        png_bytes = predictor.render_visualization(contents)
        return Response(content=png_bytes, media_type="image/png")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not render visualization: {exc}")


def _require_predictor():
    if predictor is None:
        raise HTTPException(
            status_code=503,
            detail=f"ECG model is not loaded. {load_error or ''}".strip(),
        )
