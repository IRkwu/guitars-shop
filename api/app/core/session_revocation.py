from __future__ import annotations

import threading
from collections.abc import Callable
from datetime import datetime, timezone


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class RevokedTokenStore:
    def __init__(
        self,
        *,
        clock: Callable[[], datetime] = _utc_now,
        max_entries: int = 100_000,
    ) -> None:
        if max_entries <= 0:
            raise ValueError("max_entries must be positive")
        self._clock = clock
        self._max_entries = max_entries
        self._entries: dict[str, datetime] = {}
        self._lock = threading.Lock()

    def _purge(self, now: datetime) -> None:
        expired = [token_id for token_id, expires_at in self._entries.items() if expires_at <= now]
        for token_id in expired:
            del self._entries[token_id]

    def revoke(self, token_id: str, expires_at: datetime) -> None:
        with self._lock:
            now = self._clock()
            self._purge(now)
            if expires_at <= now:
                return
            if token_id not in self._entries and len(self._entries) >= self._max_entries:
                earliest = min(self._entries, key=self._entries.__getitem__)
                del self._entries[earliest]
            self._entries[token_id] = expires_at

    def is_revoked(self, token_id: str) -> bool:
        with self._lock:
            expires_at = self._entries.get(token_id)
            if expires_at is None:
                return False
            if expires_at <= self._clock():
                del self._entries[token_id]
                return False
            return True

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()

    def __len__(self) -> int:
        with self._lock:
            self._purge(self._clock())
            return len(self._entries)


revoked_tokens = RevokedTokenStore()
