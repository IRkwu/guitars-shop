from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from app.domain.money import CLP_MAX, CLP_MAX_DECIMAL, MoneyOutOfRangeError, as_clp

VAT_RATE = Decimal("0.19")
CLP = Decimal("1")
CURRENCY = "CLP"


@dataclass(frozen=True, slots=True)
class PricedLine:
    unit_price: Decimal
    quantity: int


@dataclass(frozen=True, slots=True)
class PriceBreakdown:
    subtotal: Decimal
    discount: Decimal
    shipping: Decimal
    tax: Decimal
    total: Decimal


def _bounded_clp(value: Decimal) -> Decimal:
    if value > CLP_MAX_DECIMAL:
        raise MoneyOutOfRangeError(f"Checkout amounts cannot exceed {CLP_MAX} pesos")
    return as_clp(value)


def _checked_line_total(line: PricedLine) -> Decimal:
    if isinstance(line.quantity, bool) or not isinstance(line.quantity, int):
        raise TypeError("Checkout quantities must be integers")
    if line.quantity < 1:
        raise ValueError("Checkout quantities must be positive")
    return _bounded_clp(as_clp(line.unit_price) * line.quantity)


def calculate_checkout(lines: Sequence[PricedLine]) -> PriceBreakdown:

    if not lines:
        raise ValueError("At least one priced line is required.")

    subtotal = Decimal("0")
    for line in lines:
        subtotal = _bounded_clp(subtotal + _checked_line_total(line))
    tax = (subtotal - (subtotal / (Decimal("1") + VAT_RATE))).quantize(
        CLP,
        rounding=ROUND_HALF_UP,
    )
    discount = Decimal("0")
    shipping = Decimal("0")
    tax = _bounded_clp(tax)
    discount = _bounded_clp(discount)
    shipping = _bounded_clp(shipping)
    total = _bounded_clp(subtotal - discount + shipping)
    return PriceBreakdown(
        subtotal=subtotal,
        discount=discount,
        shipping=shipping,
        tax=tax,
        total=total,
    )
