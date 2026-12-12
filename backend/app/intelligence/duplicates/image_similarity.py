import cv2
import numpy as np

from app.intelligence.image.quality import decode_image_bytes


def compute_dhash(
    *,
    raw_bytes: bytes | None = None,
    inline_data_uri: str | None = None,
    hash_size: int = 8,
) -> int | None:
    """Computes a 64-bit perceptual difference hash (dHash) via OpenCV."""
    bgr, meta = decode_image_bytes(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
    if bgr is None:
        return None
    if meta.get("is_simulated_svg") and inline_data_uri:
        # Differentiate simulated SVG assets by their actual caption/title bytes + visual pixels
        return hash(inline_data_uri) & ((1 << 64) - 1)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (hash_size + 1, hash_size), interpolation=cv2.INTER_AREA)
    diff = resized[:, 1:] > resized[:, :-1]
    bits = 0
    for idx, val in enumerate(diff.flatten()):
        if val:
            bits |= 1 << idx
    return bits


def perceptual_similarity(hash_a: int | None, hash_b: int | None) -> float:
    if hash_a is None or hash_b is None:
        return 0.0
    xor = hash_a ^ hash_b
    dist = xor.bit_count()
    return round(max(0.0, 1.0 - (dist / 64.0)), 3)


def compute_hsv_histogram(
    *,
    raw_bytes: bytes | None = None,
    inline_data_uri: str | None = None,
) -> list[float] | None:
    """Computes normalized 24-bin Hue+Saturation signature tolerant to slight angle/crop differences."""
    bgr, meta = decode_image_bytes(raw_bytes=raw_bytes, inline_data_uri=inline_data_uri)
    if bgr is None or meta.get("is_simulated_svg"):
        return None
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [12, 2], [0, 180, 0, 256]).flatten()
    norm = float(np.linalg.norm(hist))
    if norm <= 1e-9:
        return None
    return [round(float(x / norm), 5) for x in hist]


def histogram_similarity(hist_a: list[float] | None, hist_b: list[float] | None) -> float:
    if not hist_a or not hist_b or len(hist_a) != len(hist_b):
        return 0.0
    dot = sum(a * b for a, b in zip(hist_a, hist_b))
    return round(max(0.0, min(1.0, dot)), 3)
