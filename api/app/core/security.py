from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from uuid import uuid4

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import Settings

ACCESS_COOKIE_NAME = "guitars_shop_session"
CSRF_COOKIE_NAME = "guitars_shop_csrf"
AUTH_ALGORITHM = "HS256"
MAX_BCRYPT_PASSWORD_BYTES = 72
MAX_TOKEN_CLOCK_SKEW = timedelta(minutes=1)
PASSWORD_FINGERPRINT_LENGTH = 32
_PASSWORD_FINGERPRINT_PATTERN = re.compile(r"^[0-9a-f]{32}$")


@lru_cache(maxsize=1)
def _dummy_password_hash() -> str:
    return CryptContext(schemes=["bcrypt"], deprecated="auto").hash(secrets.token_urlsafe(24))


@dataclass(frozen=True, slots=True)
class TokenPayload:
    user_id: int
    token_id: str
    issued_at: datetime
    expires_at: datetime
    password_fingerprint: str


class SecurityService:
    def __init__(self, settings: Settings) -> None:
        settings.validate_auth()
        self._settings = settings
        self._passwords = CryptContext(schemes=["bcrypt"], deprecated="auto")

    def hash_password(self, password: str) -> str:
        if len(password.encode("utf-8")) > MAX_BCRYPT_PASSWORD_BYTES:
            raise ValueError("Password must not exceed 72 UTF-8 bytes")
        return self._passwords.hash(password)

    def verify_password(self, password: str, password_hash: str) -> bool:
        if len(password.encode("utf-8")) > MAX_BCRYPT_PASSWORD_BYTES:
            return False
        return self._passwords.verify(password, password_hash)

    def verify_dummy_password(self, password: str) -> None:
        self.verify_password(password, _dummy_password_hash())

    def password_fingerprint(self, password_hash: str) -> str:
        digest = hmac.new(
            self._settings.jwt_secret.encode("utf-8"),
            password_hash.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return digest[:PASSWORD_FINGERPRINT_LENGTH]

    def matches_password_fingerprint(self, fingerprint: str, password_hash: str) -> bool:
        return hmac.compare_digest(fingerprint, self.password_fingerprint(password_hash))

    def create_access_token(self, user_id: int, password_hash: str) -> str:
        issued_at = datetime.now(timezone.utc)
        expires_at = issued_at + timedelta(minutes=self._settings.access_token_expire_minutes)
        return jwt.encode(
            {
                "sub": str(user_id),
                "jti": str(uuid4()),
                "iat": issued_at,
                "exp": expires_at,
                "pwd": self.password_fingerprint(password_hash),
            },
            self._settings.jwt_secret,
            algorithm=AUTH_ALGORITHM,
        )

    def decode_access_token(self, token: str) -> TokenPayload:
        try:
            payload = jwt.decode(
                token,
                self._settings.jwt_secret,
                algorithms=[AUTH_ALGORITHM],
            )
            issued_at = datetime.fromtimestamp(payload["iat"], timezone.utc)
            expires_at = datetime.fromtimestamp(payload["exp"], timezone.utc)
            password_fingerprint = payload["pwd"]
            if (
                not isinstance(password_fingerprint, str)
                or _PASSWORD_FINGERPRINT_PATTERN.fullmatch(password_fingerprint) is None
            ):
                raise ValueError("Invalid or expired session token")
            if (
                issued_at.tzinfo is None
                or issued_at.utcoffset() is None
                or expires_at.tzinfo is None
                or expires_at.utcoffset() is None
                or issued_at > expires_at
                or issued_at > datetime.now(timezone.utc) + MAX_TOKEN_CLOCK_SKEW
            ):
                raise ValueError("Invalid or expired session token")
            return TokenPayload(
                user_id=int(payload["sub"]),
                token_id=str(payload["jti"]),
                issued_at=issued_at,
                expires_at=expires_at,
                password_fingerprint=password_fingerprint,
            )
        except (
            JWTError,
            KeyError,
            OSError,
            TypeError,
            OverflowError,
            ValueError,
        ) as error:
            raise ValueError("Invalid or expired session token") from error
