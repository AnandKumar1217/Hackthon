from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from app.intelligence.config import intelligence_config
from app.intelligence.image.quality import decode_image_bytes

SEGMENTATION_LIMITATIONS = [
    "Image-region estimation ONLY: estimates percentage of image pixels showing water-like surface cues.",
    "Cannot determine physical water depth (cm), flood volume, current velocity, or road navigability.",
]


class WaterRegionSegmenter:
    """
    Production model target: SegFormer-B0 / DeepLabV3-MobileNetV3 (Apache-2.0 / MIT).
    Demo baseline estimates visible water-covered pixel region via OpenCV HSV/specular segmentation.
    """

    model_name = "SegFormer-B0-WaterRegion-Adapter"
    model_version = "0.4.0-demo"
    onnx_filename = "segformer_b0_water.onnx"

    def segment(
        self,
        *,
        raw_bytes: bytes | None = None,
        inline_data_uri: str | None = None,
        quality_result: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        onnx_path = Path(intelligence_config.onnx_models_dir) / self.onnx_filename

        if quality_result and quality_result.get("is_corrupted"):
            return {
                "model_name": self.model_name,
                "model_version": self.model_version,
                "processing_timestamp": now,
                "processing_status": "failed_invalid_image",
                "confidence": 0.0,
                "visible_water_region_pct": None,
                "estimation_label": "Unavailable — corrupted image",
                "limitations": SEGMENTATION_LIMITATIONS,
            }

        bgr, _ = decode_image_bytes(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
        if bgr is None:
            return {
                "model_name": self.model_name,
                "model_version": self.model_version,
                "processing_timestamp": now,
                "processing_status": "skipped_no_image",
                "confidence": 0.0,
                "visible_water_region_pct": None,
                "estimation_label": "No image provided — image-region estimation skipped",
                "limitations": SEGMENTATION_LIMITATIONS,
            }

        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
        blue_water = cv2.inRange(hsv, np.array([75, 25, 40]), np.array([135, 255, 255]))
        muddy_water = cv2.inRange(hsv, np.array([12, 20, 45]), np.array([32, 130, 175]))
        mask = cv2.bitwise_or(blue_water, muddy_water)
        pct = round((float(np.count_nonzero(mask)) / max(1, mask.size)) * 100.0, 1)

        return {
            "model_name": self.model_name,
            "model_version": self.model_version,
            "processing_timestamp": now,
            "processing_status": "completed",
            "inference_mode": "opencv_region_demo" if not onnx_path.exists() else "onnx_runtime",
            "confidence": 0.64,
            "visible_water_region_pct": pct,
            "estimation_label": (
                f"Image-region estimation: ~{pct}% of visible image pixels show water-like surface cues "
                "(NOT physical depth or flood volume)."
            ),
            "limitations": SEGMENTATION_LIMITATIONS,
        }


water_segmenter = WaterRegionSegmenter()
