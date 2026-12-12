from collections import Counter
import math
import re

from app.intelligence.multilingual import analyze_multilingual_text

STOPWORDS = {
    "the", "and", "near", "with", "from", "that", "this", "into", "onto",
    "road", "street", "water", "flood", "flooding", "report", "bengaluru",
}


def tokenize(text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9\u0900-\u097f\u0c00-\u0c7f\u0c80-\u0cff]+", text.lower())
    return [t for t in tokens if len(t) > 2 and t not in STOPWORDS]


def _char_trigrams(text: str) -> Counter[str]:
    cleaned = re.sub(r"\s+", " ", text.lower().strip())
    if len(cleaned) < 3:
        return Counter()
    return Counter(cleaned[i : i + 3] for i in range(len(cleaned) - 2))


def _cosine(ca: Counter[str], cb: Counter[str]) -> float:
    if not ca or not cb:
        return 0.0
    vocab = set(ca.keys()) | set(cb.keys())
    dot = sum(ca[w] * cb[w] for w in vocab)
    mag_a = math.sqrt(sum(v * v for v in ca.values()))
    mag_b = math.sqrt(sum(v * v for v in cb.values()))
    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


def compute_text_similarity(text_a: str, text_b: str) -> float:
    """
    Phase 11 Multimodal & Cross-Lingual Text Similarity:
    Combines word-token cosine similarity, char-trigram similarity, and shared multilingual
    flood-concept matching (e.g. Kannada 'ಮೋರಿ' <-> English 'drain').
    """
    ta = tokenize(text_a)
    tb = tokenize(text_b)
    word_cos = _cosine(Counter(ta), Counter(tb))
    tri_cos = _cosine(_char_trigrams(text_a), _char_trigrams(text_b))

    ca = set(analyze_multilingual_text(text_a)["matched_concepts"])
    cb = set(analyze_multilingual_text(text_b)["matched_concepts"])
    concept_jaccard = (len(ca & cb) / len(ca | cb)) if (ca and cb) else 0.0

    blended = 0.55 * word_cos + 0.25 * tri_cos + 0.20 * concept_jaccard
    return round(min(1.0, max(0.0, blended)), 3)
