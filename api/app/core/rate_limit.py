from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable

from starlette.requests import Request

from app.core.errors import TooManyRequestsError

FIFTEEN_MINUTES = 15 * 60
ONE_HOUR = 60 * 60


class SlidingWindowRateLimiter:
    def __init__(
        self,
        *,
        limit: int,
        window_seconds: float,
        max_keys: int = 10_000,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if limit <= 0 or window_seconds <= 0 or max_keys <= 0:
            raise ValueError("Rate limiter limit, window and max_keys must be positive")
        self._limit = limit
        self._window = float(window_seconds)
        self._max_keys = max_keys
        self._clock = clock
        self._events: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float] | None:
        events = self._events.get(key)
        if events is None:
            return None
        cutoff = now - self._window
        while events and events[0] <= cutoff:
            events.popleft()
        if not events:
            del self._events[key]
            return None
        return events

    def _retry_after(self, events: deque[float] | None, now: float) -> int | None:
        if events is None or len(events) < self._limit:
            return None
        return max(1, math.ceil(events[0] + self._window - now))

    def _append(self, key: str, events: deque[float] | None, now: float) -> None:
        if events is None:
            if len(self._events) >= self._max_keys:
                self._evict(now)
            events = self._events.setdefault(key, deque())
        events.append(now)

    def _evict(self, now: float) -> None:
        for key in list(self._events):
            self._prune(key, now)
        while len(self._events) >= self._max_keys:
            oldest_key = min(self._events, key=lambda item: self._events[item][-1])
            del self._events[oldest_key]

    def ensure_allowed(self, key: str) -> None:
        with self._lock:
            now = self._clock()
            retry_after = self._retry_after(self._prune(key, now), now)
        if retry_after is not None:
            raise TooManyRequestsError(retry_after)

    def record(self, key: str) -> None:
        with self._lock:
            now = self._clock()
            self._append(key, self._prune(key, now), now)

    def hit(self, key: str) -> None:
        with self._lock:
            now = self._clock()
            events = self._prune(key, now)
            retry_after = self._retry_after(events, now)
            if retry_after is None:
                self._append(key, events, now)
        if retry_after is not None:
            raise TooManyRequestsError(retry_after)

    def reset(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._events.clear()


def client_ip(request: Request) -> str:
    client = request.client
    if client is None or not client.host:
        return "unknown"
    return client.host


login_failures_by_email = SlidingWindowRateLimiter(limit=5, window_seconds=FIFTEEN_MINUTES)
login_attempts_by_ip = SlidingWindowRateLimiter(limit=30, window_seconds=FIFTEEN_MINUTES)
registrations_by_ip = SlidingWindowRateLimiter(limit=10, window_seconds=ONE_HOUR)
current_password_failures_by_user = SlidingWindowRateLimiter(
    limit=5,
    window_seconds=FIFTEEN_MINUTES,
)

ALL_LIMITERS = (
    login_failures_by_email,
    login_attempts_by_ip,
    registrations_by_ip,
    current_password_failures_by_user,
)
