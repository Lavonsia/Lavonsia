"""
ECG *image* preprocessing for the Lavonsia inference API.

IMPORTANT: this replaces an earlier version of this file that loaded
WFDB signal records (`wfdb.rdrecord`). That was left over from an
earlier design and was never compatible with the model this repo
actually trains and ships (`ai-model/src/train.py`), which classifies
PNG plot images of 12-lead ECGs, not raw WFDB signal files. Calling
`ECGPredictor.predict_image` with a `.hea`/`.dat` WFDB path will fail
loudly and clearly rather than silently returning nonsense -- see
`ai-model/MODEL_CARD.md` for the full history of this bug.
"""

from pathlib import Path
from typing import Union

import numpy as np
from PIL import Image

# Must match ai-model/src/train.py IMAGE_SIZE exactly, or inference will
# silently run on a resolution the model was never trained for.
IMAGE_SIZE = (96, 96)


def load_ecg_image(source: Union[str, Path, "Image.Image", bytes]) -> np.ndarray:
    """
    Load and prepare a single ECG plot image for inference.

    `source` may be:
      - a filesystem path (str or Path) to a PNG/JPG,
      - raw image bytes (e.g. an uploaded file's contents), or
      - an already-open PIL.Image.

    Returns a (H, W, 3) float32 array, resized to IMAGE_SIZE. Rescaling
    to [0, 1] is done by the model itself (a `Rescaling` layer), so we
    intentionally do NOT normalize here -- doing it twice would silently
    corrupt every prediction.
    """
    if isinstance(source, Image.Image):
        image = source
    elif isinstance(source, (bytes, bytearray)):
        import io

        image = Image.open(io.BytesIO(source))
    else:
        path = Path(source)
        if not path.exists():
            raise FileNotFoundError(f"ECG image not found: {path}")
        image = Image.open(path)

    image = image.convert("RGB")
    image = image.resize(IMAGE_SIZE)

    array = np.asarray(image, dtype=np.float32)

    if array.shape != (IMAGE_SIZE[0], IMAGE_SIZE[1], 3):
        raise ValueError(f"Unexpected ECG image shape after resize: {array.shape}")

    return array
