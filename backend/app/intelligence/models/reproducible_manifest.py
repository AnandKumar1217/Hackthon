"""
Phase 17 Reproducible Research Experiment Manifest, Model Card & Dataset Card Generator.
Keeps experimental manifests isolated from production routing (`is_experimental_only = True`)
and prevents fabricating field evaluation metrics by binding strictly to live synthetic diagnostics.
"""
from datetime import datetime, timezone
import hashlib
import json
import platform
from typing import Any

import cv2
import numpy as np

from app.intelligence.models.evaluate_synthetic import run_multicondition_diagnostic_evaluation


def build_reproducible_experiment_manifest(seed: int = 42) -> dict[str, Any]:
    np.random.seed(seed)
    diag = run_multicondition_diagnostic_evaluation()
    config_payload = {
        "experiment_id": "fg-exp-cv-heuristic-baseline-v0.4",
        "experiment_status": "RESEARCH_PROTOTYPE_ONLY",
        "is_experimental_only": True,
        "random_seed": seed,
        "preprocessing": {
            "exif_stripped": True,
            "color_space": "BGR->HSV",
            "roi_lower_crop_ratio": 0.45,
        },
        "environment": {
            "python_version": platform.python_version(),
            "opencv_version": cv2.__version__,
            "numpy_version": np.__version__,
        },
    }
    config_digest = hashlib.sha256(json.dumps(config_payload, sort_keys=True).encode()).hexdigest()[:16]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "manifest_digest_sha256": config_digest,
        **config_payload,
        "dataset_card": {
            "dataset_id": "fg-synthetic-multicondition-n24",
            "owner": "FLOODGUARD Maintainers",
            "licence": "Repository Internal Synthetic Fixture",
            "sample_size": diag["sample_size"],
            "real_world_validity": False,
            "split_policy": "Diagnostic stress test only; train/val/test geospatial & temporal separation mandatory for real field data.",
        },
        "model_card": {
            "model_name": "MobileNetV3-FloodScene-Adapter",
            "model_version": "0.4.0-demo",
            "runtime_backend": "deterministic_opencv_heuristic_fallback",
            "intended_use": "Advisory triage stress testing & pipeline smoke checks only.",
            "out_of_scope_uses": [
                "Estimating physical water depth (cm) or current velocity (m/s)",
                "Autonomous dispatch or declaring streets safe to transit",
                "Zero-shot Bengaluru field deployment without local wet-asphalt calibration",
            ],
        },
        "measured_evaluation": diag,
    }


if __name__ == "__main__":
    print(json.dumps(build_reproducible_experiment_manifest(), indent=2))
