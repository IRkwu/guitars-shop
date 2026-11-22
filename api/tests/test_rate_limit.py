from __future__ import annotations

import asyncio
import threading
import unittest

from fastapi import FastAPI
from starlette.requests import Request

from app.core.error_handlers import register_error_handlers
from app.core.errors import ApplicationError, TooManyRequestsError
from app.core.rate_limit import SlidingWindowRateLimiter, client_ip


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _request(client: tuple[str, int] | None = ("203.0.113.7", 5000)) -> Request:
    scope = {"type": "http", "method": "POST", "path": "/", "headers": [], "query_string": b""}
    if client is not None:
        scope["client"] = client
    return Request(scope)


class SlidingWindowRateLimiterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.clock = _Clock()
        self.limiter = SlidingWindowRateLimiter(limit=3, window_seconds=60, clock=self.clock)

    def test_hit_blocks_after_limit_with_retry_after(self) -> None:
        for _ in range(3):
            self.limiter.hit("k")
        self.clock.now += 10
        with self.assertRaises(TooManyRequestsError) as raised:
            self.limiter.hit("k")
        self.assertEqual(raised.exception.status_code, 429)
        self.assertEqual(raised.exception.code, "too_many_requests")
        self.assertEqual(raised.exception.details, {"retry_after_seconds": 50})

    def test_window_slides(self) -> None:
        for _ in range(3):
            self.limiter.hit("k")
        self.clock.now += 60
        self.limiter.hit("k")

    def test_record_and_reset(self) -> None:
        for _ in range(3):
            self.limiter.record("k")
        with self.assertRaises(TooManyRequestsError):
            self.limiter.ensure_allowed("k")
        self.limiter.reset("k")
        self.limiter.ensure_allowed("k")

    def test_keys_are_independent(self) -> None:
        for _ in range(3):
            self.limiter.record("a")
        self.limiter.ensure_allowed("b")

    def test_max_keys_evicts_oldest_key(self) -> None:
        limiter = SlidingWindowRateLimiter(limit=1, window_seconds=60, max_keys=2, clock=self.clock)
        limiter.record("first")
        self.clock.now += 1
        limiter.record("second")
        self.clock.now += 1
        limiter.record("third")
        limiter.ensure_allowed("first")
        with self.assertRaises(TooManyRequestsError):
            limiter.ensure_allowed("third")

    def test_concurrent_hits_never_exceed_limit(self) -> None:
        limiter = SlidingWindowRateLimiter(limit=50, window_seconds=60, clock=self.clock)
        accepted: list[int] = []
        lock = threading.Lock()

        def worker() -> None:
            for _ in range(20):
                try:
                    limiter.hit("shared")
                except TooManyRequestsError:
                    continue
                with lock:
                    accepted.append(1)

        threads = [threading.Thread(target=worker) for _ in range(10)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(len(accepted), 50)

    def test_invalid_configuration_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            SlidingWindowRateLimiter(limit=0, window_seconds=60)
        with self.assertRaises(ValueError):
            SlidingWindowRateLimiter(limit=1, window_seconds=0)

    def test_client_ip(self) -> None:
        self.assertEqual(client_ip(_request()), "203.0.113.7")
        self.assertEqual(client_ip(_request(None)), "unknown")


class ErrorHandlerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = FastAPI()
        register_error_handlers(self.app)

    def test_429_sets_retry_after_header(self) -> None:
        handler = self.app.exception_handlers[ApplicationError]
        response = asyncio.run(handler(_request(), TooManyRequestsError(42)))
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["Retry-After"], "42")
        self.assertIn(b'"retry_after_seconds":42', response.body)
        self.assertIn(b'"code":"too_many_requests"', response.body)

    def test_unexpected_error_is_logged_with_traceback(self) -> None:
        handler = self.app.exception_handlers[Exception]
        try:
            raise RuntimeError("boom")
        except RuntimeError as error:
            captured = error
        with self.assertLogs("app.core.errors", level="ERROR") as logs:
            response = asyncio.run(handler(_request(), captured))
        self.assertEqual(response.status_code, 500)
        self.assertNotIn(b"boom", response.body)
        record = logs.records[0]
        self.assertIsNotNone(record.exc_info)
        self.assertIs(record.exc_info[1], captured)


if __name__ == "__main__":
    unittest.main()
