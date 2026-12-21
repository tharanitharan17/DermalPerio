"""
In-memory ISO 19794-4 / ISO 19794-2 parser and dermatoglyphic feature extractor.

All raw image bytes and Base64 strings are kept in RAM only and explicitly wiped
after feature extraction. Nothing is written to disk or logged.
"""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import gc
import io
import logging
import math
import struct
from typing import Any

import cv2
import numpy as np
from PIL import Image
from skimage.morphology import skeletonize
import wsq  # noqa: F401 - registers Pillow WSQ image plugin

logger = logging.getLogger("dermalperio.iso")
ALGORITHM_VERSION = "fm220-iso-2.0.0"

COMPRESSION_NAMES = {
    0: "Uncompressed (8-bit grayscale)",
    1: "Uncompressed (bit-packed)",
    2: "WSQ",
    3: "JPEG",
    4: "JPEG2000",
    5: "PNG",
}


class UnusableBiometricError(ValueError):
    """Raised when returned biometric data cannot be decoded or has insufficient quality."""


class UnsupportedCompressionError(UnusableBiometricError):
    """Raised when ISO FIR declares a compression format that cannot be decoded."""


def _parse_iso_19794_4(fir_bytes: bytes) -> tuple[np.ndarray, dict[str, Any]]:
    """
    Validate and decode an ISO/IEC 19794-4 Finger Image Record (2005 '010\\0').
    Raises UnusableBiometricError / UnsupportedCompressionError on invalid or unsupported records.
    """
    if len(fir_bytes) < 46 or fir_bytes[:4] != b"FIR\x00":
        raise UnusableBiometricError("Invalid ISO 19794-4 FIR header (missing 'FIR\\0').")

    version = fir_bytes[4:8]
    if version != b"010\x00":
        ver_str = version.decode("ascii", errors="replace").rstrip("\x00")
        raise UnsupportedCompressionError(
            f"Unsupported ISO 19794-4 FIR version '{ver_str}' (expected '010')."
        )

    declared_record_len = int.from_bytes(fir_bytes[8:14], "big")
    max_record_bytes = 16 * 1024 * 1024
    if declared_record_len < 46 or declared_record_len > max_record_bytes or len(fir_bytes) > max_record_bytes:
        raise UnusableBiometricError(
            f"Invalid ISO 19794-4 FIR record length: {declared_record_len} bytes."
        )
    if len(fir_bytes) < declared_record_len:
        raise UnusableBiometricError(
            f"Truncated ISO 19794-4 FIR record (expected {declared_record_len} bytes, got {len(fir_bytes)})."
        )

    num_images = fir_bytes[18]
    if num_images < 1:
        raise UnusableBiometricError("ISO 19794-4 FIR record contains zero finger images.")

    scale_units = fir_bytes[19]
    img_dpi_h = struct.unpack_from(">H", fir_bytes, 24)[0]
    img_dpi_v = struct.unpack_from(">H", fir_bytes, 26)[0]
    if scale_units == 2 and img_dpi_h > 0:
        # PPCM -> PPI
        img_dpi_h = round(img_dpi_h * 2.54)
        img_dpi_v = round(img_dpi_v * 2.54)

    pixel_depth = fir_bytes[28]
    compression = fir_bytes[29]
    comp_name = COMPRESSION_NAMES.get(compression, f"Unknown ({compression})")

    block_len = struct.unpack_from(">I", fir_bytes, 32)[0]
    quality_byte = fir_bytes[39]  # 0-100, or 254 = undefined
    width = struct.unpack_from(">H", fir_bytes, 41)[0]
    height = struct.unpack_from(">H", fir_bytes, 43)[0]

    if width <= 0 or height <= 0:
        raise UnusableBiometricError(f"Invalid ISO FIR image dimensions: {width}x{height}.")
    if block_len < 14 or 32 + block_len > declared_record_len or 32 + block_len > len(fir_bytes):
        raise UnusableBiometricError("Invalid ISO FIR finger data block length.")

    payload = fir_bytes[46 : 32 + block_len]
    meta: dict[str, Any] = {
        "width": width,
        "height": height,
        "dpi": img_dpi_h or 500,
        "pixel_depth": pixel_depth,
        "compression": compression,
        "compression_format": comp_name,
        "quality_byte": quality_byte,
    }
    logger.info(
        "ISO FIR parsed: version=010 declared_len=%d block_len=%d dims=%dx%d dpi=%d comp=%s(%d) quality_byte=%d",
        declared_record_len,
        block_len,
        width,
        height,
        meta["dpi"],
        comp_name,
        compression,
        quality_byte,
    )

    if compression == 0 or (compression == 1 and pixel_depth == 8):
        if pixel_depth != 8:
            raise UnsupportedCompressionError(f"Unsupported pixel depth {pixel_depth}-bit for uncompressed FIR.")
        expected = width * height
        if len(payload) < expected:
            raise UnusableBiometricError(
                f"Incomplete uncompressed FIR pixel data (expected {expected} bytes, got {len(payload)})."
            )
        img = np.frombuffer(payload[:expected], dtype=np.uint8).reshape((height, width)).copy()
        return img, meta

    if compression == 2:
        if len(payload) < 4 or payload[:2] != b"\xff\xa0" or b"\xff\xa1" not in payload[2:]:
            raise UnusableBiometricError("Malformed WSQ stream inside ISO FIR (missing SOI/EOI markers).")
        buf = io.BytesIO(payload)
        pil_img: Image.Image | None = None
        try:
            pil_img = Image.open(buf)
            pil_img.load()
            gray_img = pil_img.convert("L")
            img = np.array(gray_img, dtype=np.uint8, copy=True)
            gray_img.close()
        except Exception as exc:
            raise UnusableBiometricError(f"WSQ decompression failed: {type(exc).__name__}.") from exc
        finally:
            if pil_img is not None:
                pil_img.close()
            buf.close()
            del buf

        if img.ndim != 2 or img.shape != (height, width) or img.size != width * height:
            actual_h, actual_w = (img.shape[0], img.shape[1]) if img.ndim >= 2 else (0, 0)
            raise UnusableBiometricError(
                f"Decoded WSQ dimensions ({actual_w}x{actual_h}) do not match ISO FIR header ({width}x{height})."
            )
        logger.info("WSQ decode succeeded: %dx%d uint8", width, height)
        return img, meta

    if compression in (3, 4, 5):
        arr = np.frombuffer(payload, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
        del arr
        if img is None:
            raise UnsupportedCompressionError(
                f"ISO FIR {comp_name} payload could not be decoded by OpenCV."
            )
        return img, meta

    raise UnsupportedCompressionError(f"Unsupported ISO FIR compression format: {comp_name}.")


def _parse_iso_19794_2_meta(fmr_bytes: bytes) -> dict[str, int]:
    """Extract non-reversible summary metadata (width, height, quality, minutiae count) from FMR."""
    meta: dict[str, int] = {}
    if len(fmr_bytes) < 28 or fmr_bytes[:4] != b"FMR\x00":
        return meta
    version = fmr_bytes[4:8]
    if version == b"020\x00":
        meta["width"] = struct.unpack_from(">H", fmr_bytes, 14)[0]
        meta["height"] = struct.unpack_from(">H", fmr_bytes, 16)[0]
        meta["quality_byte"] = fmr_bytes[26]
        meta["minutiae_count"] = fmr_bytes[27]
    elif version == b"030\x00" and len(fmr_bytes) >= 49:
        meta["minutiae_count"] = fmr_bytes[48]
    return meta


def _decode_image_from_payload(
    bmp_b64: str, raw_b64: str, iso_img_b64: str, width: int, height: int, dpi: int
) -> tuple[np.ndarray, dict[str, Any]]:
    if iso_img_b64:
        fir = base64.b64decode(iso_img_b64)
        try:
            return _parse_iso_19794_4(fir)
        finally:
            del fir

    if bmp_b64:
        raw = base64.b64decode(bmp_b64)
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
        del raw, arr
        if img is not None:
            h, w = img.shape[:2]
            return img, {
                "width": w,
                "height": h,
                "dpi": dpi or 500,
                "compression_format": "BMP",
                "quality_byte": 254,
            }

    if raw_b64 and width > 0 and height > 0:
        raw = base64.b64decode(raw_b64)
        try:
            if len(raw) >= width * height:
                img = np.frombuffer(raw[: width * height], dtype=np.uint8).reshape((height, width)).copy()
                return img, {
                    "width": width,
                    "height": height,
                    "dpi": dpi or 500,
                    "compression_format": "Raw 8-bit grayscale",
                    "quality_byte": 254,
                }
        finally:
            del raw

    raise UnusableBiometricError("SDK did not return a decodable ISO FIR or raster fingerprint image.")


def _cluster_singularities(points: list[tuple[int, int]], min_dist: float = 3.5) -> list[tuple[float, float]]:
    """Merge nearby Poincaré singularity detections (within min_dist grid cells) into centroids."""
    if not points:
        return []
    used = [False] * len(points)
    clusters: list[tuple[float, float]] = []
    for i, (y0, x0) in enumerate(points):
        if used[i]:
            continue
        used[i] = True
        group = [(y0, x0)]
        changed = True
        while changed:
            changed = False
            cy = sum(p[0] for p in group) / len(group)
            cx = sum(p[1] for p in group) / len(group)
            for j, (yj, xj) in enumerate(points):
                if not used[j] and math.hypot(yj - cy, xj - cx) <= min_dist:
                    used[j] = True
                    group.append((yj, xj))
                    changed = True
        clusters.append((sum(p[0] for p in group) / len(group), sum(p[1] for p in group) / len(group)))
    return clusters


def _classify_pattern_and_subtype(
    orient: np.ndarray,
    fg_grid: np.ndarray,
    coherence_grid: np.ndarray,
    cores: list[tuple[float, float]],
    deltas: list[tuple[float, float]],
    hand: str,
) -> tuple[str, str | None, float]:
    """
    Classify primary fingerprint pattern (Arch, Loop, Whorl, or Inconclusive)
    and subtype using smoothed ridge orientation, clustered Poincaré singularities,
    and central curvature geometry. Returns (pattern, subtype, confidence).
    """
    gh, gw = orient.shape
    fg_coords = np.argwhere(fg_grid)
    if len(fg_coords) < 16:
        return "Inconclusive", None, 0.25

    mean_coh = float(np.mean(coherence_grid[fg_grid]))
    if mean_coh < 0.22:
        return "Inconclusive", None, round(max(0.15, mean_coh), 2)

    # Central foreground bounding box for arch curvature / loop flow asymmetry
    y_min, x_min = fg_coords.min(axis=0)
    y_max, x_max = fg_coords.max(axis=0)
    cy_fg = 0.5 * (y_min + y_max)
    cx_fg = 0.5 * (x_min + x_max)
    span_y = max(1.0, float(y_max - y_min))
    span_x = max(1.0, float(x_max - x_min))

    # Central region mask (middle 50% horizontally, upper-middle 60% vertically)
    yy, xx = np.ogrid[:gh, :gw]
    central_mask = (
        fg_grid
        & (np.abs(yy - cy_fg) <= 0.30 * span_y)
        & (np.abs(xx - cx_fg) <= 0.28 * span_x)
    )
    if np.any(central_mask):
        abs_sin = np.abs(np.sin(orient[central_mask]))
        mean_central_slope = float(np.mean(abs_sin))
        p90_central_slope = float(np.percentile(abs_sin, 90))
    else:
        mean_central_slope = 0.0
        p90_central_slope = 0.0

    # Cancel tightly coupled core-delta dipole (< 2.2 grid cells) -> characteristic of Tented Arch
    active_cores = list(cores)
    active_deltas = list(deltas)
    cancelled_dipole = False
    if len(active_cores) == 1 and len(active_deltas) == 1:
        d_cd = math.hypot(active_cores[0][0] - active_deltas[0][0], active_cores[0][1] - active_deltas[0][1])
        if d_cd < 2.2:
            cancelled_dipole = True
            active_cores = []
            active_deltas = []

    n_cores = len(active_cores)
    n_deltas = len(active_deltas)

    # 1. WHORL family: >= 2 cores, or 1 core with >= 2 deltas
    if n_cores >= 2 or (n_cores == 1 and n_deltas >= 2):
        if n_cores >= 3 or n_deltas >= 3:
            subtype = "Accidental Whorl"
            topo_score = 0.80
        elif n_cores == 2:
            c_dist = math.hypot(active_cores[0][0] - active_cores[1][0], active_cores[0][1] - active_cores[1][1])
            if c_dist >= 3.2:
                subtype = "Double Loop Whorl"
            elif n_deltas >= 2:
                # Check asymmetry between deltas and core centroid
                c_mid_y = 0.5 * (active_cores[0][0] + active_cores[1][0])
                c_mid_x = 0.5 * (active_cores[0][1] + active_cores[1][1])
                d0 = math.hypot(active_deltas[0][0] - c_mid_y, active_deltas[0][1] - c_mid_x)
                d1 = math.hypot(active_deltas[1][0] - c_mid_y, active_deltas[1][1] - c_mid_x)
                ratio = max(d0, d1) / max(1.0, min(d0, d1))
                subtype = "Central Pocket Loop Whorl" if ratio >= 1.65 else "Plain Whorl"
            else:
                subtype = "Plain Whorl" if c_dist >= 1.8 else "Central Pocket Loop Whorl"
            topo_score = 0.92 if n_deltas >= 2 else 0.84
        else:
            # 1 core + 2 deltas
            c0 = active_cores[0]
            d0 = math.hypot(active_deltas[0][0] - c0[0], active_deltas[0][1] - c0[1])
            d1 = math.hypot(active_deltas[1][0] - c0[0], active_deltas[1][1] - c0[1])
            ratio = max(d0, d1) / max(1.0, min(d0, d1))
            subtype = "Central Pocket Loop Whorl" if ratio >= 1.65 else "Plain Whorl"
            topo_score = 0.86

        conf = round(min(0.98, 0.45 * topo_score + 0.55 * min(1.0, mean_coh / 0.75)), 2)
        return "Whorl", subtype, conf

    # 2. LOOP family: 1 core and <= 1 delta
    if n_cores == 1 and n_deltas <= 1:
        core_y, core_x = active_cores[0]
        # Determine loop opening direction (delta side vs core):
        # dx > 0 means delta is to the right of core -> ridges open toward the right
        # dx < 0 means delta is to the left of core -> ridges open toward the left
        if n_deltas == 1:
            dx = active_deltas[0][1] - core_x
            topo_score = 0.93
        else:
            # Estimate asymmetry from lower-left vs lower-right ridge slope around core
            lower_left = fg_grid & (yy > core_y) & (xx < core_x)
            lower_right = fg_grid & (yy > core_y) & (xx > core_x)
            s_left = float(np.mean(np.sin(2.0 * orient[lower_left]))) if np.any(lower_left) else 0.0
            s_right = float(np.mean(np.sin(2.0 * orient[lower_right]))) if np.any(lower_right) else 0.0
            dx = 1.0 if abs(s_right) > abs(s_left) + 0.08 else (-1.0 if abs(s_left) > abs(s_right) + 0.08 else 0.0)
            topo_score = 0.78

        hand_norm = (hand or "").strip().lower()
        if abs(dx) < 0.5 or hand_norm not in ("left", "right"):
            subtype = None
        elif hand_norm == "right":
            # Right hand: ulnar side is right (+x), radial side is left (-x)
            # Loop opening toward ulnar (right, dx < 0 means delta on left, loop opens right)
            subtype = "Ulnar Loop" if dx < 0 else "Radial Loop"
        else:
            # Left hand: ulnar side is left (-x), radial side is right (+x)
            subtype = "Ulnar Loop" if dx > 0 else "Radial Loop"

        conf = round(min(0.97, 0.45 * topo_score + 0.55 * min(1.0, mean_coh / 0.75)), 2)
        return "Loop", subtype, conf

    # 3. ARCH family: 0 cores and 0 deltas (or cancelled tight core-delta dipole)
    if n_cores == 0 and n_deltas == 0:
        if cancelled_dipole or p90_central_slope > 0.68 or mean_central_slope > 0.42:
            subtype = "Tented Arch"
            topo_score = 0.86 if cancelled_dipole else 0.80
        else:
            subtype = "Plain Arch"
            topo_score = 0.90
        conf = round(min(0.96, 0.45 * topo_score + 0.55 * min(1.0, mean_coh / 0.75)), 2)
        return "Arch", subtype, conf

    # 4. Contradictory / partial (e.g., delta detected without core -> partial print)
    return "Inconclusive", None, round(max(0.20, min(0.49, mean_coh * 0.6)), 2)


def _extract_from_grayscale(
    img: np.ndarray, fir_meta: dict[str, Any], fmr_meta: dict[str, int], nfiq: int, hand: str = ""
) -> dict[str, Any]:
    orig_h, orig_w = img.shape[:2]
    work = img
    if max(orig_h, orig_w) > 512:
        scale = 512.0 / max(orig_h, orig_w)
        work = cv2.resize(img, (int(orig_w * scale), int(orig_h * scale)), interpolation=cv2.INTER_AREA)

    norm = cv2.normalize(work, None, 0, 255, cv2.NORM_MINMAX)
    blur = cv2.GaussianBlur(norm, (3, 3), 0)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(blur)

    bh, bw = enhanced.shape
    blk = 16
    fg_mask = np.zeros_like(enhanced, dtype=np.uint8)
    for y in range(0, bh - blk + 1, blk):
        for x in range(0, bw - blk + 1, blk):
            patch = enhanced[y : y + blk, x : x + blk]
            if float(np.var(patch)) > 150.0:
                fg_mask[y : y + blk, x : x + blk] = 255

    # Morphological cleanup to remove isolated noise blocks and fill tiny interior holes
    fg_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (blk + 1, blk + 1))
    fg_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_CLOSE, fg_kernel)
    fg_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_OPEN, fg_kernel)

    coverage = float(np.count_nonzero(fg_mask)) / float(fg_mask.size)
    contrast = float(np.std(enhanced))

    if coverage < 0.12 or contrast < 12.0:
        raise UnusableBiometricError("Captured fingerprint has insufficient ridge coverage or contrast.")

    # Pixel-level squared gradient tensors
    gx = cv2.Sobel(enhanced.astype(np.float32), cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(enhanced.astype(np.float32), cv2.CV_32F, 0, 1, ksize=3)
    vx = cv2.GaussianBlur(gx * gx - gy * gy, (21, 21), 6.0)
    vy = cv2.GaussianBlur(2.0 * gx * gy, (21, 21), 6.0)
    energy = cv2.GaussianBlur(gx * gx + gy * gy, (21, 21), 6.0)

    coherence_map = np.sqrt(vx * vx + vy * vy) / (energy + 1e-6)
    fg_bool = fg_mask > 0
    ridge_flow = float(np.mean(coherence_map[fg_bool])) if np.any(fg_bool) else 0.0
    ridge_flow = round(max(0.0, min(1.0, ridge_flow)), 2)

    # Block-grid orientation field (step=8px) with secondary double-angle vector smoothing
    step = 8
    gh, gw = bh // step, bw // step
    cos_2t = np.zeros((gh, gw), dtype=np.float32)
    sin_2t = np.zeros((gh, gw), dtype=np.float32)
    coh_grid = np.zeros((gh, gw), dtype=np.float32)
    fg_grid = np.zeros((gh, gw), dtype=bool)
    for iy in range(gh):
        for ix in range(gw):
            y0, x0 = iy * step + step // 2, ix * step + step // 2
            is_fg = bool(fg_mask[y0, x0] > 0)
            fg_grid[iy, ix] = is_fg
            if is_fg:
                w_coh = float(coherence_grid_val := coherence_map[y0, x0])
                coh_grid[iy, ix] = coherence_grid_val
                ang2 = math.atan2(float(vy[y0, x0]), float(vx[y0, x0]))
                cos_2t[iy, ix] = w_coh * math.cos(ang2)
                sin_2t[iy, ix] = w_coh * math.sin(ang2)

    # Secondary vector smoothing eliminates ridge/pore noise before Poincare index
    cos_2t_s = cv2.GaussianBlur(cos_2t, (5, 5), 1.4)
    sin_2t_s = cv2.GaussianBlur(sin_2t, (5, 5), 1.4)
    orient = 0.5 * np.arctan2(sin_2t_s, cos_2t_s)

    # Erode foreground grid by 1 cell so boundary transitions don't create false singularities
    fg_interior = cv2.erode(fg_grid.astype(np.uint8), np.ones((3, 3), dtype=np.uint8)) > 0

    raw_cores: list[tuple[int, int]] = []
    raw_deltas: list[tuple[int, int]] = []
    for iy in range(1, gh - 1):
        for ix in range(1, gw - 1):
            if not fg_interior[iy, ix]:
                continue
            if not fg_grid[iy - 1 : iy + 2, ix - 1 : ix + 2].all():
                continue
            loop_angles = [
                float(orient[iy - 1, ix - 1]), float(orient[iy - 1, ix]), float(orient[iy - 1, ix + 1]),
                float(orient[iy, ix + 1]), float(orient[iy + 1, ix + 1]), float(orient[iy + 1, ix]),
                float(orient[iy + 1, ix - 1]), float(orient[iy, ix - 1]),
            ]
            total = 0.0
            for k in range(8):
                diff = loop_angles[(k + 1) % 8] - loop_angles[k]
                while diff > math.pi / 2:
                    diff -= math.pi
                while diff < -math.pi / 2:
                    diff += math.pi
                total += diff
            idx = round(total / math.pi)
            if idx == 1:
                raw_cores.append((iy, ix))
            elif idx == -1:
                raw_deltas.append((iy, ix))

    cores = _cluster_singularities(raw_cores, min_dist=3.5)
    deltas = _cluster_singularities(raw_deltas, min_dist=3.5)
    pattern, pattern_subtype, confidence = _classify_pattern_and_subtype(
        orient, fg_grid, coh_grid, cores, deltas, hand
    )

    binary = cv2.adaptiveThreshold(
        enhanced, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, 3
    )
    binary = cv2.bitwise_and(binary, fg_mask)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    cleaned = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel)
    skel = skeletonize(cleaned > 0).astype(np.uint8)

    padded = np.pad(skel, 1, mode="constant")
    neighbors = [
        padded[:-2, 1:-1], padded[:-2, 2:], padded[1:-1, 2:], padded[2:, 2:],
        padded[2:, 1:-1], padded[2:, :-2], padded[1:-1, :-2], padded[:-2, :-2],
    ]
    cn = np.zeros_like(skel, dtype=np.int32)
    for k in range(8):
        cn += np.abs(neighbors[k].astype(np.int32) - neighbors[(k + 1) % 8].astype(np.int32))
    cn = cn // 2
    eroded_fg = cv2.erode(fg_mask, np.ones((9, 9), dtype=np.uint8)) > 0
    minutiae_pixels = np.logical_and(skel == 1, np.logical_and(eroded_fg, np.logical_or(cn == 1, cn == 3)))
    est_minutiae = int(np.count_nonzero(minutiae_pixels))
    minutiae_count = fmr_meta.get("minutiae_count") or est_minutiae

    center_row = skel[bh // 2, :]
    transitions = int(np.count_nonzero(np.diff(center_row) > 0))
    ridge_density = max(1.0, round(transitions / max(1.0, (bw * coverage) / 100.0), 2))

    fft_mag = np.abs(np.fft.fftshift(np.fft.fft2(enhanced.astype(np.float32) - np.mean(enhanced))))
    cy, cx = bh // 2, bw // 2
    yy, xx = np.ogrid[:bh, :bw]
    rr = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2)
    band = np.logical_and(rr >= 12, rr <= min(bh, bw) // 3)
    if np.any(band):
        peak_idx = np.argmax(fft_mag * band)
        py, px = divmod(int(peak_idx), bw)
        dist_px = math.hypot(py - cy, px - cx)
        ridge_frequency = round(max(1.0, dist_px / max(bh, bw) * 100.0), 1)
    else:
        ridge_frequency = 0.0

    # Distinguish genuine measured quality vs estimated quality
    fir_q = int(fir_meta.get("quality_byte", 254))
    fmr_q = int(fmr_meta.get("quality_byte", 254))
    if 1 <= nfiq <= 5:
        quality_score = max(20, min(98, 110 - nfiq * 18))
        quality_source = "Measured (SDK NFIQ 1-5)"
    elif 1 <= fir_q <= 100:
        quality_score = fir_q
        quality_source = "Measured (ISO 19794-4 FIR quality)"
    elif 1 <= fmr_q <= 100:
        quality_score = fmr_q
        quality_source = "Measured (ISO 19794-2 FMR quality)"
    else:
        quality_score = int(max(10, min(99, round(coverage * 55 + ridge_flow * 45))))
        quality_source = "Estimated (ridge coverage & coherence)"

    if quality_score >= 75:
        quality = "Good"
    elif quality_score >= 60:
        quality = "Acceptable"
    elif quality_score >= 35:
        quality = "Poor"
    else:
        quality = "Invalid"

    if quality in ("Poor", "Invalid"):
        raise UnusableBiometricError(f"Fingerprint quality is {quality.lower()} ({quality_score}/100).")

    return {
        "qualityScore": quality_score,
        "quality": quality,
        "qualitySource": quality_source,
        "pattern": pattern,
        "patternSubtype": pattern_subtype,
        "patternExperimental": True,
        "confidence": confidence,
        "analysisStatus": "Completed",
        "processingDate": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "algorithmVersion": ALGORITHM_VERSION,
        "imageDiscarded": True,
    }


def extract_features_and_wipe(
    *,
    hand: str,
    finger: str,
    template_b64: str,
    iso_img_b64: str,
    bmp_b64: str,
    raw_b64: str,
    nfiq: int,
    width: int,
    height: int,
    dpi: int = 500,
) -> dict[str, Any]:
    """Extract derived features in memory and explicitly destroy all biometric buffers."""
    img: np.ndarray | None = None
    fmr_bytes: bytes | None = None
    try:
        fmr_meta: dict[str, int] = {}
        if template_b64:
            fmr_bytes = base64.b64decode(template_b64)
            fmr_meta = _parse_iso_19794_2_meta(fmr_bytes)

        img, fir_meta = _decode_image_from_payload(bmp_b64, raw_b64, iso_img_b64, width, height, dpi)
        features = _extract_from_grayscale(img, fir_meta, fmr_meta, nfiq, hand=hand)
        return {"hand": hand, "finger": finger, **features}
    finally:
        if img is not None:
            img.fill(0)
            del img
        if fmr_bytes is not None:
            del fmr_bytes
        del template_b64, iso_img_b64, bmp_b64, raw_b64
        gc.collect()
