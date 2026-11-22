from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, conint

from app.domain.commerce import ShipmentStatus
from app.domain.money import CLP_MAX

PositiveStrictInt = conint(strict=True, gt=0)
CLPAmount = conint(strict=True, ge=0, le=CLP_MAX)


class ShipmentStatusPatch(BaseModel):
    status: ShipmentStatus

    class Config:
        extra = "forbid"


class ShipmentRead(BaseModel):
    shipment_id: PositiveStrictInt
    order_id: PositiveStrictInt
    status: ShipmentStatus
    shipment_date: date | None = None
    delivery_date: date | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    price: CLPAmount | None = None

    class Config:
        extra = "forbid"


ShipmentStatusUpdate = ShipmentStatusPatch
ShipmentResponse = ShipmentRead
