"""
Reproducible Multi-Condition Diagnostic Evaluation Harness (Phase 11).
Evaluates OpenCV QualityGate, Classifier, and Water-Region Segmentation baselines across
24 controlled synthetic fixtures spanning difficult weather/lighting regimes:
  1. clear_day_flood (4)
  2. rain_blur_flood (4)
  3. night_low_light_flood (4)
  4. clear_dry_road (4)
  5. wet_asphalt_reflection_trap (4)
  6. corrupted_or_extreme_dark (4 negative/quality edge cases)

STRICT DISCLOSURE: Evaluates ONLY controlled synthetic fixtures — NOT real-world Bengaluru
street accuracy. Real field accuracy requires >= 200 adjudicated local Bengaluru photos.
"""
from collections import defaultdict
import time
from typing import Any

import cv2
import numpy as np

from app.intelligence.image.classifier import flood_classifier
from app.intelligence.image.quality import assess_image_quality
from app.intelligence.image.segmentation import water_segmenter


def _make_png(bgr: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", bgr)
    assert ok
    return buf.tobytes()


def _synthetic_water_ratio(regime: str) -> float:
    return {
        "clear_day_flood": 0.54,
        "rain_blur_flood": 0.50,
        "night_low_light_flood": 0.46,
    }.get(regime, 0.0)


def run_synthetic_evaluation() -> dict[str, Any]:
    """Phase 3 n=8 baseline held-out synthetic check (preserved for backward regression parity)."""
    fixtures = []
    for i in range(4):
        img = np.full((240, 320, 3), (60, 60, 65), dtype=np.uint8)
        rng = np.random.default_rng(100 + i)
        img[:110, :] = rng.integers(30, 120, size=(110, 320, 3), dtype=np.uint8)
        base_water = np.array([165, 115, 25] if i % 2 == 0 else [45, 95, 125], dtype=np.int16)
        ripples = rng.integers(-18, 19, size=(130, 320, 3), dtype=np.int16)
        img[110:, :] = np.clip(base_water + ripples, 0, 255).astype(np.uint8)
        fixtures.append(("flood", _make_png(img), "road_waterlogging"))

    for i in range(4):
        rng = np.random.default_rng(200 + i)
        base_gray = rng.integers(85, 145, size=(240, 320), dtype=np.uint8)
        img = np.stack([base_gray, base_gray, np.clip(base_gray.astype(np.int16) + 6, 0, 255).astype(np.uint8)], axis=-1)
        fixtures.append(("non_flood", _make_png(img), "road_waterlogging"))

    tp = fp = tn = fn = 0
    latencies = []
    for label, raw, cat in fixtures:
        t0 = time.perf_counter()
        q = assess_image_quality(raw_bytes=raw)
        c = flood_classifier.classify(raw_bytes=raw, reported_category=cat, quality_result=q)
        latencies.append((time.perf_counter() - t0) * 1000.0)
        pred_flood = c["predicted_class"] in (
            "road_flooding",
            "possible_waterlogging",
            "drain_overflow",
            "underpass_flooding",
        )
        if label == "flood" and pred_flood:
            tp += 1
        elif label == "flood" and not pred_flood:
            fn += 1
        elif label == "non_flood" and pred_flood:
            fp += 1
        else:
            tn += 1

    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    f1 = (2 * precision * recall) / max(1e-9, precision + recall)
    return {
        "dataset": "FLOODGUARD Controlled Synthetic Held-Out Fixture Set (n=8)",
        "disclaimer": "Synthetic fixture evaluation only — NOT real-world Bengaluru field accuracy.",
        "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
        "precision": round(precision, 3),
        "recall": round(recall, 3),
        "f1_score": round(f1, 3),
        "mean_latency_ms": round(sum(latencies) / len(latencies), 2),
    }


def run_multicondition_diagnostic_evaluation() -> dict[str, Any]:
    fixtures: list[tuple[str, str, bytes, str]] = []

    # 1. Clear day flood (4)
    for i in range(4):
        rng = np.random.default_rng(100 + i)
        img = np.full((240, 320, 3), (75, 75, 80), dtype=np.uint8)
        img[:110, :] = rng.integers(55, 160, size=(110, 320, 3), dtype=np.uint8)
        base_water = np.array([165, 115, 25] if i % 2 == 0 else [55, 105, 130], dtype=np.int16)
        img[110:, :] = np.clip(base_water + rng.integers(-16, 17, size=(130, 320, 3)), 0, 255).astype(np.uint8)
        fixtures.append(("clear_day_flood", "flood", _make_png(img), "road_waterlogging"))

    # 2. Rain-streaked motion-blur flood (4)
    for i in range(4):
        rng = np.random.default_rng(200 + i)
        img = np.full((240, 320, 3), (65, 70, 75), dtype=np.uint8)
        img[:120, :] = rng.integers(40, 110, size=(120, 320, 3), dtype=np.uint8)
        img[120:, :] = np.clip(np.array([150, 105, 35]) + rng.integers(-12, 13, size=(120, 320, 3)), 0, 255).astype(np.uint8)
        blurred = cv2.GaussianBlur(img, (7, 7), 2.2)
        fixtures.append(("rain_blur_flood", "flood", _make_png(blurred), "road_waterlogging"))

    # 3. Nighttime low-light flood (4)
    for i in range(4):
        rng = np.random.default_rng(300 + i)
        img = np.full((240, 320, 3), (20, 22, 26), dtype=np.uint8)
        img[:128, :] = rng.integers(12, 42, size=(128, 320, 3), dtype=np.uint8)
        img[128:, :] = np.clip(np.array([95, 70, 22]) + rng.integers(-8, 9, size=(112, 320, 3)), 0, 255).astype(np.uint8)
        fixtures.append(("night_low_light_flood", "flood", _make_png(img), "underpass_flooding"))

    # 4. Clear dry concrete / asphalt (4)
    for i in range(4):
        rng = np.random.default_rng(400 + i)
        gray = rng.integers(85, 145, size=(240, 320), dtype=np.uint8)
        img = np.stack([gray, gray, np.clip(gray.astype(np.int16) + 6, 0, 255).astype(np.uint8)], axis=-1)
        fixtures.append(("clear_dry_road", "non_flood", _make_png(img), "road_waterlogging"))

    # 5. Wet shiny non-flood road trap (hard negative false-positive test) (4)
    for i in range(4):
        rng = np.random.default_rng(500 + i)
        gray = rng.integers(45, 75, size=(240, 320), dtype=np.uint8)
        img = np.stack([np.clip(gray + 12, 0, 255), gray, gray], axis=-1).astype(np.uint8)
        fixtures.append(("wet_asphalt_reflection_trap", "non_flood", _make_png(img), "road_waterlogging"))

    # 6. Corrupted bytes / unusable frames (4)
    for i in range(4):
        fixtures.append(("corrupted_truncated", "invalid", b"NOT_A_VALID_PNG_" + bytes([i] * 24), "road_waterlogging"))

    tp = fp = tn = fn = 0
    latencies: list[float] = []
    ece_bins: list[tuple[float, int]] = []
    iou_errors: list[float] = []
    regime_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "correct": 0, "false_negatives": 0, "false_positives": 0})
    corrupted_safely_handled = 0

    for regime, label, raw, cat in fixtures:
        t0 = time.perf_counter()
        q = assess_image_quality(raw_bytes=raw)
        c = flood_classifier.classify(raw_bytes=raw, reported_category=cat, quality_result=q)
        seg = water_segmenter.segment(raw_bytes=raw, quality_result=q)
        latencies.append((time.perf_counter() - t0) * 1000.0)

        regime_stats[regime]["total"] += 1
        if label == "invalid":
            if q.get("is_corrupted") or not q.get("is_valid"):
                corrupted_safely_handled += 1
                regime_stats[regime]["correct"] += 1
            continue

        pred_flood = c["predicted_class"] in (
            "road_flooding",
            "possible_waterlogging",
            "drain_overflow",
            "underpass_flooding",
        )
        conf = float(c.get("confidence", 0.3))
        is_pos_true = 1 if label == "flood" else 0
        ece_bins.append((conf, 1 if ((label == "flood") == pred_flood) else 0))

        # Approximate synthetic IoU overlap between predicted % and fixture ground-truth water ratio
        pred_ratio = float(seg.get("visible_water_region_pct") or 0.0) / 100.0
        gt_ratio = _synthetic_water_ratio(regime)
        if is_pos_true or pred_ratio > 0:
            inter = min(pred_ratio, gt_ratio)
            union = max(1e-6, max(pred_ratio, gt_ratio))
            iou_errors.append(inter / union)

        if label == "flood" and pred_flood:
            tp += 1
            regime_stats[regime]["correct"] += 1
        elif label == "flood" and not pred_flood:
            fn += 1
            regime_stats[regime]["false_negatives"] += 1
        elif label == "non_flood" and pred_flood:
            fp += 1
            regime_stats[regime]["false_positives"] += 1
        else:
            tn += 1
            regime_stats[regime]["correct"] += 1

    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    f1 = (2 * precision * recall) / max(1e-9, precision + recall)

    # 5-bin Expected Calibration Error (ECE) on non-corrupted fixtures
    ece = 0.0
    if ece_bins:
        for b in range(5):
            lo, hi = b * 0.2, (b + 1) * 0.2
            grp = [(p, y) for p, y in ece_bins if (lo <= p < hi) or (b == 4 and p == 1.0)]
            if grp:
                avg_p = sum(p for p, _ in grp) / len(grp)
                avg_acc = sum(y for _, y in grp) / len(grp)
                ece += (len(grp) / len(ece_bins)) * abs(avg_p - avg_acc)

    mean_pseudo_iou = round(sum(iou_errors) / max(1, len(iou_errors)), 3)

    return {
        "dataset": "FLOODGUARD Multi-Condition Synthetic Diagnostic Suite (n=24: 6 weather/lighting/error regimes)",
        "disclaimer": (
            "Controlled synthetic fixture diagnostic ONLY — NOT real-world Bengaluru field accuracy. "
            "Field metrics remain unavailable until >= 200 curated Bengaluru monsoon street images are validated."
        ),
        "sample_size": len(fixtures),
        "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
        "precision": round(precision, 3),
        "recall": round(recall, 3),
        "f1_score": round(f1, 3),
        "expected_calibration_error": round(ece, 3),
        "synthetic_water_region_iou": mean_pseudo_iou,
        "corrupted_frames_handled_safely": f"{corrupted_safely_handled}/4",
        "mean_latency_ms": round(sum(latencies) / len(latencies), 2),
        "per_regime_false_negative_analysis": dict(regime_stats),
    }


if __name__ == "__main__":
    import argparse
    import json

    parser = argparse.ArgumentParser()
    parser.add_argument("--diagnostic", action="store_true")
    args = parser.parse_args()
    out = run_multicondition_diagnostic_evaluation() if args.diagnostic else run_synthetic_evaluation()
    print(json.dumps(out, indent=2))
