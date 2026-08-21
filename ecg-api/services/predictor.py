"""
Lavonsia ECG model inference service.

Loads the from-scratch CNN trained by `ai-model/src/train.py` and runs
predictions against ECG plot images (see ai-model/MODEL_CARD.md for how
this dataset/model came to be, and its known accuracy limitations --
honesty about those limits matters more here than in most software,
since this is a *medical education* tool, not a diagnostic device).
"""

import base64
import io
from pathlib import Path
from typing import Optional, Union

import numpy as np
import tensorflow as tf
from PIL import Image, ImageDraw, ImageFont

from .preprocessing import load_ecg_image

CLASS_NAMES = [
    "conduction_disturbance",
    "hypertrophy",
    "myocardial_infarction",
    "normal",
    "st_t_change",
]

CLASS_DISPLAY_NAMES = {
    "conduction_disturbance": "Conduction Disturbance",
    "hypertrophy": "Hypertrophy",
    "myocardial_infarction": "Myocardial Infarction",
    "normal": "Normal",
    "st_t_change": "ST/T Wave Change",
}

# ecg-api/services/predictor.py -> parents[0]=services, [1]=ecg-api,
# [2]=repo root. The model lives at <repo root>/ai-model/models/, NOT
# under ecg-api/ -- this path was wrong before and silently prevented
# the model from ever loading.
PROJECT_ROOT = Path(__file__).resolve().parents[2]

MODEL_PATH = PROJECT_ROOT / "ai-model" / "models" / "lavonsia_ecg_model.keras"


class ECGPredictor:
    def __init__(self, model_path: Optional[Path] = None):
        path = Path(model_path) if model_path else MODEL_PATH

        if not path.exists():
            raise FileNotFoundError(
                f"ECG model not found: {path}\n"
                "Run `python ai-model/src/train.py` first, or check "
                "ai-model/models/legacy_broken/ for why older artifacts "
                "were retired instead of reused."
            )

        # safe_mode=False is required because this repo's earlier model
        # artifacts embedded a raw Python Lambda layer (calling
        # `preprocess_input` inline) which Keras >= 3 refuses to
        # deserialize by default for security reasons. The retrained
        # model (see ai-model/src/train.py) no longer does this -- it
        # uses a plain `Rescaling` layer -- but we keep safe_mode=False
        # here so this service also still loads any older/legacy
        # checkpoint someone points it at via model_path.
        self.model = tf.keras.models.load_model(path, safe_mode=False)

    def _predict_array(self, array: np.ndarray) -> dict:
        batch = np.expand_dims(array, axis=0)
        probabilities = self.model.predict(batch, verbose=0)[0]
        predicted_index = int(np.argmax(probabilities))

        return {
            "prediction": CLASS_NAMES[predicted_index],
            "prediction_label": CLASS_DISPLAY_NAMES[CLASS_NAMES[predicted_index]],
            "confidence": float(probabilities[predicted_index]),
            "probabilities": {
                class_name: float(probability)
                for class_name, probability in zip(CLASS_NAMES, probabilities)
            },
        }

    def predict_path(self, image_path: str) -> dict:
        array = load_ecg_image(image_path)
        return self._predict_array(array)

    def predict_bytes(self, image_bytes: bytes) -> dict:
        array = load_ecg_image(image_bytes)
        return self._predict_array(array)

    def predict_base64(self, b64_string: str) -> dict:
        if "," in b64_string and b64_string.strip().startswith("data:"):
            # strip a `data:image/png;base64,` prefix if present
            b64_string = b64_string.split(",", 1)[1]
        image_bytes = base64.b64decode(b64_string)
        return self.predict_bytes(image_bytes)

    # Backwards-compatible name used by ecg-api/main.py's older callers.
    def predict_record(self, record_path: str) -> dict:
        return self.predict_path(record_path)

    def render_visualization(
        self, source: Union[str, bytes], result: Optional[dict] = None
    ) -> bytes:
        """
        Dependency-light visualization: the (resized) ECG image on the
        left, and a horizontal probability bar chart on the right,
        colour-highlighting the predicted class. Returns PNG bytes.

        This intentionally does NOT claim to be a saliency map /
        Grad-CAM -- the underlying model's accuracy does not currently
        support that level of clinical-interpretability claim (see
        ai-model/MODEL_CARD.md's Limitations section).
        """
        if result is None:
            if isinstance(source, (bytes, bytearray)):
                result = self.predict_bytes(source)
            else:
                result = self.predict_path(str(source))

        if isinstance(source, (bytes, bytearray)):
            ecg_img = Image.open(io.BytesIO(source)).convert("RGB")
        else:
            ecg_img = Image.open(source).convert("RGB")

        panel_w, panel_h = 420, 420
        chart_w = 380
        canvas = Image.new("RGB", (panel_w + chart_w, panel_h), "white")

        thumb = ecg_img.copy()
        thumb.thumbnail((panel_w - 20, panel_h - 20))
        canvas.paste(thumb, (10, (panel_h - thumb.height) // 2))

        draw = ImageDraw.Draw(canvas)
        try:
            font = ImageFont.load_default()
        except Exception:
            font = None

        probs = result["probabilities"]
        max_prob = max(probs.values()) or 1.0
        bar_x0 = panel_w + 20
        bar_area_w = chart_w - 40
        row_h = panel_h // len(probs)

        for i, class_name in enumerate(CLASS_NAMES):
            p = probs.get(class_name, 0.0)
            y0 = i * row_h + 12
            bar_len = int(bar_area_w * (p / max_prob)) if max_prob else 0
            is_predicted = class_name == result["prediction"]
            color = (200, 60, 60) if is_predicted else (90, 130, 200)

            label = f"{CLASS_DISPLAY_NAMES[class_name]}: {p * 100:.1f}%"
            draw.text((bar_x0, y0), label, fill="black", font=font)
            draw.rectangle(
                [bar_x0, y0 + 16, bar_x0 + max(bar_len, 2), y0 + 30],
                fill=color,
            )

        out = io.BytesIO()
        canvas.save(out, format="PNG")
        return out.getvalue()
