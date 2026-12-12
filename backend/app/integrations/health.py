from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
import time
from typing import Callable, TypeVar

import httpx

T = TypeVar("T")


class ProviderRateLimitError(Exception):
    pass


class CircuitOpenError(Exception):
    pass


class IntegrationResilienceGuard:
    """Per-source circuit breaker, sliding-window rate limiter, and exponential backoff helper."""

    def __init__(self, failure_threshold: int = 3, cooldown_seconds: int = 120) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._failures: dict[str, int] = defaultdict(int)
        self._open_until: dict[str, datetime | None] = {}
        self._call_timestamps: dict[str, deque[float]] = defaultdict(deque)

    def check_circuit(self, source_code: str) -> None:
        open_until = self._open_until.get(source_code)
        if open_until and datetime.now(timezone.utc) < open_until:
            raise CircuitOpenError(
                f"Circuit breaker OPEN for '{source_code}' until {open_until.isoformat()}."
            )
        if open_until and datetime.now(timezone.utc) >= open_until:
            self._open_until[source_code] = None
            self._failures[source_code] = 0

    def check_rate_limit(self, source_code: str, max_per_minute: int = 30) -> None:
        now = time.monotonic()
        dq = self._call_timestamps[source_code]
        while dq and now - dq[0] > 60.0:
            dq.popleft()
        if len(dq) >= max_per_minute:
            raise ProviderRateLimitError(
                f"Provider rate limit ({max_per_minute}/min) reached for '{source_code}'."
            )
        dq.append(now)

    def record_success(self, source_code: str) -> None:
        self._failures[source_code] = 0
        self._open_until[source_code] = None

    def record_failure(self, source_code: str) -> bool:
        self._failures[source_code] += 1
        if self._failures[source_code] >= self.failure_threshold:
            self._open_until[source_code] = datetime.now(timezone.utc) + timedelta(
                seconds=self.cooldown_seconds
            )
            return True
        return False

    def state_snapshot(self, source_code: str) -> dict:
        open_until = self._open_until.get(source_code)
        is_open = bool(open_until and datetime.now(timezone.utc) < open_until)
        return {
            "circuit_state": "OPEN" if is_open else "CLOSED",
            "consecutive_failures": self._failures.get(source_code, 0),
            "open_until": open_until.isoformat() if is_open and open_until else None,
        }


resilience_guard = IntegrationResilienceGuard()


def request_with_backoff(
    source_code: str,
    method: str,
    url: str,
    *,
    timeout: float = 10.0,
    max_attempts: int = 2,
    rate_limit_per_min: int = 30,
    client: httpx.Client | None = None,
    **kwargs,
) -> httpx.Response:
    """Execute HTTP request with circuit breaker, provider rate limit, and bounded backoff."""
    resilience_guard.check_circuit(source_code)
    resilience_guard.check_rate_limit(source_code, rate_limit_per_min)

    last_exc: Exception | None = None
    for attempt in range(max_attempts):
        try:
            if client is not None:
                resp = client.request(method, url, timeout=timeout, **kwargs)
            else:
                with httpx.Client(timeout=timeout, headers={"User-Agent": "FLOODGUARD-Phase4/1.0"}) as cli:
                    resp = cli.request(method, url, **kwargs)
            if resp.status_code in {429, 502, 503, 504} and attempt < max_attempts - 1:
                time.sleep(0.3 * (2 ** attempt))
                continue
            if resp.status_code == 429:
                resilience_guard.record_failure(source_code)
                raise ProviderRateLimitError(f"HTTP 429 Too Many Requests from '{source_code}'.")
            if resp.status_code >= 500:
                resilience_guard.record_failure(source_code)
            elif resp.status_code < 400:
                resilience_guard.record_success(source_code)
            return resp
        except ProviderRateLimitError:
            raise
        except Exception as exc:
            last_exc = exc
            if attempt < max_attempts - 1:
                time.sleep(0.25 * (2 ** attempt))
    resilience_guard.record_failure(source_code)
    assert last_exc is not None
    raise last_exc
