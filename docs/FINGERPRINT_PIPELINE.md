# Fingerprint Preprocessing Pipeline (local, Python)

Runs entirely on the local workstation. No image bytes leave the process. No
external service is contacted. The pipeline is invoked from the
`/api/participants/{id}/fingerprint/process` FastAPI endpoint.

## Dependencies
- Python 3.11+
- `opencv-python-headless`, `scikit-image`, `numpy`, `scikit-learn`
- Optional (only if separately approved): `tensorflow` / `keras`

## Steps
1. **Receive** — read multipart body into an in-memory `bytes` buffer.
2. **Validate** — MIME, size ≤ 8 MB, decode with `cv2.imdecode` — reject if `None`.
3. **Grayscale** — `cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)`.
4. **Resize (if needed)** — cap longest edge to 512 px.
5. **Normalize** — `cv2.normalize(gray, None, 0, 255, cv2.NORM_MINMAX)`.
6. **Noise reduction** — `cv2.GaussianBlur(img, (3,3), 0)`.
7. **Contrast enhancement** — CLAHE (`cv2.createCLAHE(clipLimit=2.0)`).
8. **Threshold** — `cv2.adaptiveThreshold` (Gaussian).
9. **Segmentation** — mask non-ridge background using local variance.
10. **Morphology** — `cv2.morphologyEx` open/close to clean speckle.
11. **Skeletonize** — `skimage.morphology.skeletonize` when required.
12. **Quality check** — compute a composite score from ridge clarity + coverage.
    - Reject Poor/Invalid → log failed event, discard image, return 422.
13. **Feature extraction**
    - Pattern classification (Whorl/Loop/Arch) — orientation-field / Poincaré-index method.
    - Ridge density — count ridges in ROI windows / area.
    - Minutiae count — crossing-number method on skeleton.
    - Ridge flow — dominant orientation coherence.
    - Ridge frequency — FFT along dominant direction.
14. **Discard image** — explicit `del`, overwrite the buffer, `gc.collect()`.
15. **Persist features only** — insert into `fingerprint_features` table.

## Skeleton (FastAPI)

```python
from fastapi import APIRouter, UploadFile, File, HTTPException
import cv2, numpy as np, gc

router = APIRouter()

@router.post("/api/participants/{pid}/fingerprint/process")
async def process(pid: str, file: UploadFile = File(...)):
    raw = await file.read()
    if len(raw) == 0 or len(raw) > 8 * 1024 * 1024:
        raise HTTPException(422, "Invalid file size")
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
    if img is None:
        raise HTTPException(422, "Cannot decode image")
    try:
        features = extract_features(img)     # pure function
        if features["quality"] in ("Poor", "Invalid"):
            raise HTTPException(422, "Fingerprint quality insufficient")
        save_features(pid, features)         # DB insert
        return {**features, "image_stored": False}
    finally:
        # CRITICAL: destroy raw image references
        del raw, arr, img
        gc.collect()
```

## Never do

- `img.tofile(...)`, `cv2.imwrite(...)` — no image persistence anywhere.
- Logging: `log.info(f"got file {file.filename}")` is OK; **never** log bytes.
- Do not include image bytes in error messages, tracebacks, or metrics.
- Do not send bytes to any third-party service.
