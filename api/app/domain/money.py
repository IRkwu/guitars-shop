from __future__ import annotations

from decimal import Decimal, InvalidOperation

CLP_QUANTUM = Decimal("1")
CLP_MAX = 999_999_999
CLP_MAX_DECIMAL = Decimal(str(CLP_MAX))


class MoneyOutOfRangeError(ValueError):
    pass


def _validate_whole_amount(amount: Decimal) -> Decimal:
    if amount != amount.to_integral_value():
        raise ValueError("CLP amounts must be whole pesos")
    if amount > CLP_MAX_DECIMAL:
        raise MoneyOutOfRangeError(f"CLP amounts cannot exceed {CLP_MAX} pesos")
    return amount


def _as_decimal(value: int | str | Decimal) -> Decimal:
    if isinstance(value, bool):
        raise TypeError("Boolean values are not valid money amounts")
    if not isinstance(value, (int, str, Decimal)):
        raise TypeError("Money must be an integer, string, or Decimal")

    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise ValueError("Money must be a valid decimal amount") from None

    if not amount.is_finite():
        raise ValueError("Money must be finite")
    if amount < 0:
        raise ValueError("Money cannot be negative")
    return amount


def as_clp(value: int | str | Decimal) -> Decimal:

    return _validate_whole_amount(_as_decimal(value)).quantize(CLP_QUANTUM)


def to_clp_int(value: Decimal) -> int:

    return int(as_clp(value))
