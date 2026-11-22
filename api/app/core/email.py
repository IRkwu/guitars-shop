from __future__ import annotations

from app.core.errors import UnsupportedEmailIdentityError


def _is_printable_ascii(character: str) -> bool:
    codepoint = ord(character)
    return 0x21 <= codepoint <= 0x7E


def normalize_email_identity(value: str) -> str:

    if not isinstance(value, str):
        raise UnsupportedEmailIdentityError()

    candidate = value.strip()
    if not candidate or any(not _is_printable_ascii(character) for character in candidate):
        raise UnsupportedEmailIdentityError()
    return candidate.lower()
