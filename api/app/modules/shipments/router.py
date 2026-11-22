from __future__ import annotations

from fastapi import APIRouter, Depends, Path, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_admin, require_csrf
from app.database.session import get_db
from app.models.user import User

from . import service
from .schemas import ShipmentRead, ShipmentStatusPatch

router = APIRouter()
order_router = APIRouter(prefix="/orders", tags=["shipments"])
shipment_router = APIRouter(prefix="/shipments", tags=["shipments"])
admin_router = APIRouter(prefix="/admin/shipments", tags=["admin-shipments"])


@order_router.get("/{order_id}/shipment", response_model=ShipmentRead)
def read_order_shipment(
    order_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShipmentRead:
    return service.get_shipment_for_order(
        db,
        owner_id=current_user.id,
        order_id=order_id,
    )


@shipment_router.get("/{shipment_id}", response_model=ShipmentRead)
def read_owner_shipment(
    shipment_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShipmentRead:
    return service.get_shipment_for_owner(
        db,
        owner_id=current_user.id,
        shipment_id=shipment_id,
    )


@admin_router.patch(
    "/{shipment_id}/status",
    response_model=ShipmentRead,
    status_code=status.HTTP_200_OK,
)
def patch_shipment_status(
    payload: ShipmentStatusPatch,
    shipment_id: int = Path(..., gt=0),
    _admin: User = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ShipmentRead:
    return service.update_shipment_status(
        db,
        shipment_id=shipment_id,
        target_status=payload.status,
    )


router.include_router(order_router)
router.include_router(shipment_router)
router.include_router(admin_router)
