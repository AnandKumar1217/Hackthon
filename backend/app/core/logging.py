from collections import deque
import json
import logging
import re
from datetime import datetime, timezone
from threading import Lock

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_RE = re.compile(r"(?:\+?91[-\s]?)?[6-9]\d{9}\b")
_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")
_SECRET_KV_RE = re.compile(r'(?i)(password|token|secret|authorization)\s*[:=]\s*["\']?([^\s"\',}]+)')


def sanitize_log_text(value: str) -> str:
    """Scrub accidental PII (emails, phones), JWT tokens, and secrets before writing structured logs."""
    cleaned = _JWT_RE.sub("[REDACTED_JWT]", value)
    cleaned = _EMAIL_RE.sub("[REDACTED_EMAIL]", cleaned)
    cleaned = _PHONE_RE.sub("[REDACTED_PHONE]", cleaned)
    cleaned = _SECRET_KV_RE.sub(lambda m: f"{m.group(1)}=[REDACTED]", cleaned)
    return cleaned


class RequestMetricsTracker:
    """In-process sliding window observability metrics for API availability and latency."""

    def __init__(self, maxlen: int = 1000) -> None:
        self._latencies: deque[float] = deque(maxlen=maxlen)
        self._lock = Lock()
        self.total_requests = 0
        self.client_errors = 0
        self.server_errors = 0

    def record(self, status_code: int, latency_ms: float) -> None:
        with self._lock:
            self.total_requests += 1
            if 400 <= status_code < 500:
                self.client_errors += 1
            elif status_code >= 500:
                self.server_errors += 1
            self._latencies.append(latency_ms)

    def snapshot(self) -> dict:
        with self._lock:
            vals = sorted(self._latencies)
            n = len(vals)
            avg_ms = round(sum(vals) / n, 2) if n else 0.0
            p95_ms = round(vals[min(n - 1, int(n * 0.95))], 2) if n else 0.0
            err_rate = round((self.server_errors / max(1, self.total_requests)) * 100.0, 2)
            return {
                "total_requests": self.total_requests,
                "client_errors_4xx": self.client_errors,
                "server_errors_5xx": self.server_errors,
                "server_error_rate_pct": err_rate,
                "avg_latency_ms": avg_ms,
                "p95_latency_ms": p95_ms,
            }


metrics_tracker = RequestMetricsTracker()


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": sanitize_log_text(record.getMessage()),
        }
        if hasattr(record, "extra_fields") and isinstance(record.extra_fields, dict):
            for k, v in record.extra_fields.items():
                payload[k] = sanitize_log_text(v) if isinstance(v, str) else v
        if record.exc_info:
            payload["exception"] = sanitize_log_text(self.formatException(record.exc_info))
        return json.dumps(payload)


def setup_logging(debug: bool = True) -> logging.Logger:
    logger = logging.getLogger("floodguard")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
    logger.setLevel(logging.DEBUG if debug else logging.INFO)
    logger.propagate = False
    return logger


logger = setup_logging()
