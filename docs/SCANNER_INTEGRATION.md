# Fingerprint Scanner Integration (local Python backend)

The frontend never touches a fingerprint image. It calls three loopback
endpoints on the local FastAPI backend (`http://127.0.0.1:8000`). The backend
owns the scanner SDK, all device credentials, and the memory lifecycle of the
raw scan.

## Endpoints

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/scanner/status` | — | `{ "connected": true, "deviceName": "..." }` |
| POST | `/api/participants/{id}/fingerprint/capture` | `{ "hand": "Right", "finger": "Index" }` | capture result (below) |
| POST | `/api/participants/{id}/fingerprint/release` | `{ "hand": "Right", "finger": "Index" }` | `{ "discarded": true }` |

Capture result (non-image research fields only):

```json
{
  "hand": "Right", "finger": "Index",
  "qualityScore": 84, "quality": "Good",
  "pattern": "Loop", "confidence": 0.91,
  "ridgeDensity": 14, "minutiaeCount": 52,
  "ridgeFlow": 0.62, "ridgeFrequency": 9.4,
  "processingDate": "2026-09-03T15:00:00Z",
  "algorithmVersion": "fp-1.0.0",
  "imageDiscarded": true
}
```

Status codes: `409` scanner disconnected, `422` quality insufficient,
`500` processing failure (nothing is saved), connection error → the frontend
reports "Local fingerprint processing service is unavailable".

`confidence` MUST be `null` when the classifier cannot produce a valid value —
the UI then shows "Not provided" instead of a fabricated number.

## Adapter interface (hardware implementation PENDING)

```python
# backend/scanner/adapter.py
from abc import ABC, abstractmethod
from dataclasses import dataclass

@dataclass
class RawScan:
    """In-memory only. Never written to disk, never returned over HTTP."""
    pixels: bytes
    width: int
    height: int
    dpi: int

class ScannerAdapter(ABC):
    @abstractmethod
    def is_connected(self) -> bool: ...
    @abstractmethod
    def device_name(self) -> str: ...
    @abstractmethod
    def capture(self, hand: str, finger: str, timeout_s: float = 15.0) -> RawScan: ...
    @abstractmethod
    def release(self) -> None:
        """Zero and free every internal buffer held by the SDK."""

class PendingHardwareAdapter(ScannerAdapter):
    """TODO: implement against the procured scanner SDK
    (e.g. Futronic / Mantra / SecuGen). Device credentials come from the
    backend's local config file — never from the frontend."""
```

## Capture handler contract

```python
scan = adapter.capture(hand, finger)          # raw stays in RAM
try:
    features = extract_features(scan)         # FINGERPRINT_PIPELINE.md
    if features["quality"] in ("Poor", "Invalid"):
        raise HTTPException(422, "Fingerprint quality insufficient")
    SESSION_BUFFERS[(pid, hand, finger)] = scan   # RAM-only, TTL <= 60 s
    return {**features, "imageDiscarded": False}
except Exception:
    _wipe(scan); adapter.release(); raise
```

`/release` wipes the buffer (`bytearray` overwrite, `del`, `gc.collect()`),
calls `adapter.release()`, and returns `{"discarded": true}`. A watchdog wipes
any buffer older than its TTL. The frontend shows
"Original fingerprint image discarded" only after this call succeeds.

## Never

- No `cv2.imwrite`, `tofile`, tmp files, or template files (`.ist`, `.fmr`, …).
- No image bytes in logs, tracebacks, metrics, analytics, or API responses.
- No external/cloud call — the process binds to `127.0.0.1` only.
- No image-upload fallback path; if the scanner is unavailable, the capture fails.
