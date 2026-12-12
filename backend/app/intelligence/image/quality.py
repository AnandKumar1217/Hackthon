import base64
from datetime import datetime, timezone
import io
import re
from typing import Any

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from app.intelligence.config import intelligence_config

IMAGE_LIMITATIONS = [
    "Automated image quality checks cannot verify scene authenticity or GPS accuracy.",
    "Synthetic SVG demo captures are evaluated as simulated demonstration assets.",
]


def decode_image_bytes(
    *,
    raw_bytes: bytes | None = None,
    inline_data_uri: str | None = None,
) -> tuple[np.ndarray | None, dict[str, Any]]:
    """
    Decodes raster image bytes or inline data URIs into an OpenCV BGR array.
    Handles synthetic SVG demonstration assets gracefully without crashing.
    """
    if inline_data_uri:
        if inline_data_uri.startswith("data:image/svg+xml"):
            # Render deterministic synthetic canvas representation for SVG demo assets
            canvas = np.full((380, 640, 3), (75, 55, 35), dtype=np.uint8)
            canvas[220:, :] = (160, 110, 30)  # Simulated water band in lower frame
            cv2.rectangle(canvas, (235, 205), (375, 249), (226, 232, 240), -1)
            return canvas, {"source_format": "image/svg+xml", "is_simulated_svg": True}

        match = re.match(r"^data:([^;]+);base64,(.+)$", inline_data_uri, flags=re.DOTALL)
        if match:
            try:
                raw_bytes = base64.b64decode(match.group(2))
            except Exception:
                return None, {"decode_error": "Invalid base64 image payload"}

    if not raw_bytes:
        return None, {"decode_error": "No image payload provided"}

    try:
        pil_img = Image.open(io.BytesIO(raw_bytes))
        pil_img.verify()
        pil_img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        rgb = np.array(pil_img)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        return bgr, {"source_format": pil_img.format or "raster", "is_simulated_svg": False}
    except (UnidentifiedImageError, Exception) as exc:
        return None, {"decode_error": f"Corrupted or unreadable image: {exc}"}


def assess_image_quality(
    *,
    raw_bytes: bytes | None = None,
    inline_data_uri: str | None = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    bgr, meta = decode_image_bytes(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)

    if bgr is None:
        return {
            "model_name": "FG-OpenCV-QualityGate",
            "model_version": "1.0.0",
            "processing_timestamp": now,
            "processing_status": "failed_corrupted",
            "confidence": 0.95,
            "is_valid": False,
            "is_corrupted": True,
            "is_blurry": False,
            "is_low_light": False,
            "is_low_resolution": False,
            "possible_screenshot": False,
            "width": 0,
            "height": 0,
            "blur_score": 0.0,
            "mean_brightness": 0.0,
            "warnings": [meta.get("decode_error", "Corrupted or missing image")],
            "limitations": IMAGE_LIMITATIONS,
        }

    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    mean_luma = float(np.mean(gray))

    # Detect flat uniform regions + sharp axis-aligned UI edges typical of phone screenshots
    hist = cv2.calcHist([gray], [0], None, [32], [0, 256]).flatten()
    dominant_bin_ratio = float(np.max(hist) / max(1, gray.size))
    possible_screenshot = bool(not meta.get("is_simulated_svg") and dominant_bin_ratio > 0.68)

    is_low_res = w < intelligence_config.min_resolution_px or h < intelligence_config.min_resolution_px
    is_blurry = bool(not meta.get("is_simulated_svg") and blur_score < intelligence_config.blur_laplacian_threshold)
    is_low_light = mean_luma < intelligence_config.low_light_mean_luma_threshold

    warnings: list[str] = []
    if is_low_res:
        warnings.append(f"Low resolution ({w}x{h}px)")
    if is_blurry:
        warnings.append(f"Possible motion/focus blur (Laplacian={blur_score:.1f})")
    if is_low_light:
        warnings.append(f"Low-light capture (mean luma={mean_luma:.1f})")
    if possible_screenshot:
        warnings.append("High uniform background ratio suggests possible screenshot or non-scene capture")

    return {
        "model_name": "FG-OpenCV-QualityGate",
        "model_version": "1.0.0",
        "processing_timestamp": now,
        "processing_status": "completed",
        "confidence": 0.90,
        "is_valid": not is_low_res,
        "is_corrupted": False,
        "is_blurry": is_blurry,
        "is_low_light": is_low_light,
        "is_low_resolution": is_low_res,
        "possible_screenshot": possible_screenshot,
        "is_simulated_svg": bool(meta.get("is_simulated_svg")),
        "width": int(w),
        "height": int(h),
        "blur_score": round(blur_score, 2),
        "mean_brightness": round(mean_luma, 2),
        "warnings": warnings,
        "limitations": IMAGE_LIMITATIONS,
    }
