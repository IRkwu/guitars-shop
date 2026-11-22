from fastapi import APIRouter

from app.modules.addresses.router import router as addresses_router
from app.modules.auth.router import router as auth_router
from app.modules.catalog.router import admin_router as admin_catalog_router
from app.modules.catalog.router import router as catalog_router
from app.modules.custom_builds.router import router as custom_builds_router
from app.modules.orders.router import admin_router as admin_orders_router
from app.modules.orders.router import router as orders_router
from app.modules.reviews.router import router as reviews_router
from app.modules.shipments.router import router as shipments_router
from app.modules.users.router import admin_router as admin_users_router
from app.modules.users.router import router as users_router
from app.modules.wishlist.router import router as wishlist_router

router = APIRouter(prefix="/api/v1")
router.include_router(auth_router)
router.include_router(users_router)
router.include_router(admin_users_router)
router.include_router(catalog_router)
router.include_router(admin_catalog_router)
router.include_router(custom_builds_router)
router.include_router(orders_router)
router.include_router(admin_orders_router)
router.include_router(shipments_router)
router.include_router(addresses_router)
router.include_router(wishlist_router)
router.include_router(reviews_router)
