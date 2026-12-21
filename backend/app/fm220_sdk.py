"""
Local Access Computech FM220U L1 SDK client.

Communicates strictly with localhost ACPL services:
- ACPL_TEMPLATE_API_SERVICE: https://localhost:4443 (fallback http://localhost:8090)
- ACPL_L1_RDSERVICE: https://localhost:11200 (for RELEASEFM220 handle release)

Never logs or persists biometric payloads (templateBase64, isoImgBase64, bmpBase64, raw).
"""
from __future__ import annotations

from dataclasses import dataclass
import http.client
import logging
import os
import ssl
import time
from typing import Any
from urllib.parse import urlparse

import requests
import urllib3

# Local ACPL services use a self-signed localhost certificate (ACPLSelfHost.pfx).
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

logger = logging.getLogger("dermalperio.fm220")

ACPL_API_URLS = [
    os.getenv("ACPL_API_HTTPS_URL", "https://localhost:4443"),
    os.getenv("ACPL_API_HTTP_URL", "http://localhost:8090"),
]
ACPL_RD_RELEASE_URL = os.getenv(
    "ACPL_RD_RELEASE_URL", "https://localhost:11200/rd/releasefm220"
)


class SDKUnavailableError(RuntimeError):
    """Raised when the local ACPL Capture API service cannot be reached."""


class ScannerDisconnectedError(RuntimeError):
    """Raised when the ACPL service reports no FM220U L1 scanner connected."""


class CaptureQualityError(RuntimeError):
    """Raised when finger placement/quality/timeout prevents a valid capture."""


class CaptureFailedError(RuntimeError):
    """Raised when the SDK returns an unexpected capture failure."""


@dataclass
class SDKCapturePayload:
    serial_number: str
    model: str
    device_code: str
    template_b64: str
    iso_img_b64: str
    bmp_b64: str
    raw_b64: str
    nfiq: int
    width: int
    height: int
    dpi: int


def release_from_rd_service(timeout_s: float = 3.0) -> bool:
    """Ask ACPL_L1_RDSERVICE to release the FM220U L1 handle so the Capture API can use it."""
    parsed = urlparse(ACPL_RD_RELEASE_URL)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (11200 if parsed.scheme == "https" else 11100)
    path = f"{parsed.path or '/rd/releasefm220'}?ts={int(time.time() * 1000)}"
    conn: http.client.HTTPConnection | None = None
    try:
        if parsed.scheme == "https":
            ctx = ssl._create_unverified_context()
            conn = http.client.HTTPSConnection(host, port, timeout=timeout_s, context=ctx)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout_s)
        conn.request("RELEASEFM220", path)
        resp = conn.getresponse()
        resp.read()
        return resp.status == 200
    except Exception as exc:
        logger.debug("RELEASEFM220 skipped/unavailable: %s", type(exc).__name__)
        return False
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def _request_json(endpoint: str, timeout_s: float) -> dict[str, Any]:
    last_exc: Exception | None = None
    for base in ACPL_API_URLS:
        url = f"{base.rstrip('/')}{endpoint}"
        try:
            resp = requests.get(
                url,
                timeout=timeout_s,
                verify=False,
                headers={"Accept": "application/json"},
            )
            logger.info("ACPL SDK GET %s -> HTTP %s", url, resp.status_code)
            resp.raise_for_status()
            return resp.json()
        except requests.exceptions.RequestException as exc:
            logger.warning("ACPL SDK GET %s failed: %s", url, type(exc).__name__)
            last_exc = exc
            continue
    raise SDKUnavailableError(
        f"ACPL Capture API service is unavailable ({type(last_exc).__name__ if last_exc else 'unreachable'})."
    )


def get_scanner_status() -> dict[str, Any]:
    """Query FM220U L1 connection status via /FM220/getserial without capturing biometrics."""
    data = _request_json("/FM220/getserial", timeout_s=4.0)
    err = int(data.get("errorCode", -1))
    if err == 100:
        # RD service may be holding the COM port; release once and re-check.
        if release_from_rd_service():
            data = _request_json("/FM220/getserial", timeout_s=4.0)
            err = int(data.get("errorCode", -1))

    if err == 0 and data.get("serialNumber"):
        mi = str(data.get("mi") or "FM220U L1").strip()
        sn = str(data.get("serialNumber") or "").strip()
        return {
            "connected": True,
            "deviceName": f"{mi} ({sn})" if sn else mi,
            "detail": str(data.get("status") or "Success"),
        }

    status_msg = str(data.get("status") or "Fingerprint scanner is not connected.")
    return {
        "connected": False,
        "deviceName": str(data.get("mi") or "FM220U L1"),
        "detail": status_msg,
    }


def capture_fingerprint(timeout_s: float = 22.0) -> SDKCapturePayload:
    """Trigger a single real FM220U L1 capture via /FM220/gettmpl."""
    data = _request_json("/FM220/gettmpl", timeout_s=timeout_s)
    err = int(data.get("errorCode", -1))
    if err == 100:
        # Try releasing from RD service once before declaring disconnected.
        if release_from_rd_service():
            data = _request_json("/FM220/gettmpl", timeout_s=timeout_s)
            err = int(data.get("errorCode", -1))

    status_msg = str(data.get("status") or "").strip()
    template_b64 = str(data.get("templateBase64") or data.get("Base64ISOTemplate") or "")
    iso_img_b64 = str(data.get("isoImgBase64") or "")
    bmp_b64 = str(data.get("bmpBase64") or data.get("Base64BMPIMage") or "")
    raw_b64 = str(data.get("Base64RAWIMage") or "")

    logger.info(
        "ACPL /FM220/gettmpl response: errorCode=%s status=%r has_iso=%s(len=%d) has_tmpl=%s(len=%d) has_bmp=%s nfiq=%s",
        err,
        status_msg,
        bool(iso_img_b64),
        len(iso_img_b64),
        bool(template_b64),
        len(template_b64),
        bool(bmp_b64),
        data.get("NFIQ"),
    )

    if err != 0:
        low = status_msg.lower()
        if err == 100 or "connect" in low or "not found" in low or ("device" in low and "open" in low):
            raise ScannerDisconnectedError(status_msg or "Fingerprint scanner is not connected.")
        if any(k in low for k in ("timeout", "time out", "finger", "quality", "nfiq", "cancel", "blank", "dry", "wet")):
            raise CaptureQualityError(status_msg or "Fingerprint capture timed out or quality was insufficient.")
        raise CaptureFailedError(status_msg or f"SDK capture failed (errorCode={err}).")

    if not any((iso_img_b64, bmp_b64, raw_b64, template_b64)):
        raise CaptureFailedError("SDK returned success without fingerprint data.")

    return SDKCapturePayload(
        serial_number=str(data.get("serialNumber") or ""),
        model=str(data.get("mi") or "FM220U L1"),
        device_code=str(data.get("dc") or ""),
        template_b64=template_b64,
        iso_img_b64=iso_img_b64,
        bmp_b64=bmp_b64,
        raw_b64=raw_b64,
        nfiq=int(data.get("NFIQ") or 0),
        width=int(data.get("imageWidth") or 0),
        height=int(data.get("imageHeight") or 0),
        dpi=int(data.get("imageDPI") or 500),
    )
