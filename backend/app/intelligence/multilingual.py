"""
Multilingual Citizen Intelligence (Phase 11).
Supports English (en), Kannada (kn), Telugu (te), and Hindi (hi) script and transliterated cues.
STRICT RULE: Never overwrites original citizen text; provides additive advisory glosses only.
Neural speech recognition (e.g. AI4Bharat IndicConformer MIT) remains an unloaded P2 hook cleanly
so operators retain full control over typed and citizen-edited transcripts.
"""
from typing import Any

# Cross-lingual concept lexicon mapping native Unicode + Latin transliterations -> English operational tags
MULTILINGUAL_CONCEPTS: list[dict[str, Any]] = [
    {
        "concept": "life_safety_trap",
        "category_hint": "underpass_flooding",
        "urgent": True,
        "english": "Possible trapped person / vehicle submersion",
        "terms": [
            "trapped", "stuck", "submerged", "drowning", "stranded", "help", "rescue", "ambulance",
            "ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡ", "ಮುಳುಗಿದೆ", "ಸಹಾಯ", "ರಕ್ಷಣೆ", "sikihakkondide", "mulugide", "sahaya",
            "చిక్కుకుపోయ", "మునిగిపోయింది", "సహాయం", "రక్షణ", "chikkukunnaru", "munigindi",
            "फंसे", "डूब", "मदद", "बचाव", "phas", "doob",
        ],
    },
    {
        "concept": "electrical_hazard",
        "category_hint": "electrical_hazard",
        "urgent": True,
        "english": "Live wire / electrical feeder hazard in water",
        "terms": [
            "wire", "electric", "spark", "transformer", "shock", "bescom", "current",
            "ವಿದ್ಯುತ್", "ತಂತಿ", "ಶಾಕ್", "current wire", "tanti",
            "విద్యుత్", "కరెంట్", "తీగ", "షాక్",
            "बिजली", "तार", "करंट", "ट्रांसफार्मर", "bijli",
        ],
    },
    {
        "concept": "underpass_flooding",
        "category_hint": "underpass_flooding",
        "urgent": True,
        "english": "Underpass / railway subway inundation",
        "terms": [
            "underpass", "subway", "tunnel", "bridge dip",
            "ಅಂಡರ್‌ಪಾಸ್", "ಅಂಡರ್ಪಾಸ್", "ಸುರಂಗ",
            "అండర్‌పాస్", "అండర్ పాస్", "సొరంగం",
            "अंडरपास", "सुरंग",
        ],
    },
    {
        "concept": "drain_overflow",
        "category_hint": "drain_overflow",
        "urgent": False,
        "english": "Stormwater drain / manhole / rajakaluve overflow",
        "terms": [
            "drain", "manhole", "culvert", "rajakaluve", "gutter", "sewer", "overflow", "blocked",
            "ಮೋರಿ", "ಚರಂಡಿ", "ರಾಜಕಾಲುವೆ", "ಮ್ಯಾನ್‌ಹೋಲ್", "mori", "charandi", "kaluve",
            "డ్రెయిన్", "మ్యాన్‌హోల్", "కాలువ", "మొరి", "kaluva", "morii",
            "नाला", "नाली", "मैनहोल", "गटर", "nala", "naali",
        ],
    },
    {
        "concept": "road_waterlogging",
        "category_hint": "road_waterlogging",
        "urgent": False,
        "english": "Standing road waterlogging / flooded carriageway",
        "terms": [
            "waterlog", "flood", "stagnant", "knee deep", "waist", "traffic", "road",
            "ನೀರು", "ಪ್ರವಾಹ", "ರಸ್ತೆ", "ಜಲಾವೃತ", "neeru", "pravaha", "raste",
            "నీరు", "వరద", "రోడ్డు", "జలమయం", "neellu", "varada", "rodd",
            "पानी", "बाढ़", "जलभराव", "सड़क", "paani", "baadh", "sadak",
        ],
    },
]


def _detect_scripts(text: str) -> list[str]:
    scripts: list[str] = []
    has_kn = any("\u0C80" <= ch <= "\u0CFF" for ch in text)
    has_te = any("\u0C00" <= ch <= "\u0C7F" for ch in text)
    has_hi = any("\u0900" <= ch <= "\u097F" for ch in text)
    has_latin = any(("a" <= ch.lower() <= "z") for ch in text)
    if has_kn:
        scripts.append("kn")
    if has_te:
        scripts.append("te")
    if has_hi:
        scripts.append("hi")
    if has_latin:
        scripts.append("en_or_romanized")
    return scripts or ["unknown"]


def analyze_multilingual_text(
    text: str,
    *,
    declared_language: str | None = None,
) -> dict[str, Any]:
    """
    Analyzes citizen flood description without modifying `original_text`.
    Extracts script detection, matched domain concepts, urgency hints, and operator English gloss.
    """
    raw = text or ""
    lowered = raw.lower()
    scripts = _detect_scripts(raw)

    non_latin = [s for s in scripts if s in {"kn", "te", "hi"}]
    if len(non_latin) == 1:
        detected_language = non_latin[0]
    elif len(non_latin) > 1:
        detected_language = "mixed"
    elif declared_language in {"en", "kn", "te", "hi"}:
        detected_language = declared_language
    else:
        detected_language = "en"

    matched_concepts: list[str] = []
    matched_terms: list[str] = []
    gloss_parts: list[str] = []
    urgent_triggers: list[str] = []
    category_hint: str | None = None

    for spec in MULTILINGUAL_CONCEPTS:
        hits = [term for term in spec["terms"] if term in lowered or term in raw]
        if hits:
            matched_concepts.append(spec["concept"])
            matched_terms.extend(hits[:3])
            gloss_parts.append(spec["english"])
            if spec["urgent"]:
                urgent_triggers.extend(hits[:2])
            if category_hint is None:
                category_hint = spec["category_hint"]

    if gloss_parts:
        operator_gloss = (
            f"ADVISORY GLOSS ({detected_language.upper()}): " + "; ".join(gloss_parts)
        )
    elif detected_language != "en":
        operator_gloss = (
            f"ADVISORY GLOSS ({detected_language.upper()}): No high-confidence lexicon phrase matched — "
            "human multilingual operator review recommended."
        )
    else:
        operator_gloss = "Original English submission — no translation gloss needed."

    return {
        "original_text": raw,
        "detected_language": detected_language,
        "detected_scripts": scripts,
        "extracted_category_hint": category_hint,
        "matched_concepts": matched_concepts,
        "matched_terms": list(dict.fromkeys(matched_terms)),
        "urgency_keywords": list(dict.fromkeys(urgent_triggers)),
        "english_gloss": operator_gloss,
        "translation_is_advisory_only": True,
        "requires_human_review": detected_language in {"kn", "te", "hi", "mixed"} or bool(urgent_triggers),
        "voice_asr_status": "not_loaded_offline (IndicConformer MIT planned P2; manual editable transcript supported)",
    }


def expand_multilingual_search_terms(query: str) -> list[str]:
    """Expands cross-lingual flood queries (e.g. 'neeru' / 'నీరు' / 'ನೀರು' -> 'water', 'flood')."""
    q = (query or "").strip()
    if not q:
        return []
    q_low = q.lower()
    expanded = {q_low}
    for spec in MULTILINGUAL_CONCEPTS:
        if any(term in q_low or term in q for term in spec["terms"]) or q_low in spec["english"].lower():
            for t in spec["terms"][:10]:
                expanded.add(t.lower())
            expanded.add(spec["concept"].replace("_", " "))
    return list(expanded)
