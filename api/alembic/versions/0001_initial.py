import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "addresses",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('street_name', sa.String(), nullable=False),
        sa.Column('region', sa.String(), nullable=False),
        sa.Column('commune', sa.String(), nullable=False),
        sa.Column('directions', sa.String(), nullable=True),
        sa.Column('address_type', sa.String(), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.CheckConstraint('((archived_at IS NULL) OR (is_active IS FALSE))', name='ck_addresses_archived_not_default'),
        sa.PrimaryKeyConstraint('id', name='addresses_pkey'),
    )
    op.create_table(
        "bodies",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('code', sa.String(length=100), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('description', sa.String(length=500), nullable=True),
        sa.Column('sale_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('stock', sa.Integer(), nullable=False),
        sa.Column('image_link', sa.String(), nullable=True),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('stage_requirements', sa.JSON(), server_default=sa.text("'{}'::json"), nullable=False),
        sa.CheckConstraint("((code)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)", name='ck_bodies_code_lower_kebab'),
        sa.CheckConstraint('(sale_price >= (0)::numeric)', name='ck_bodies_sale_price_non_negative'),
        sa.CheckConstraint('(stage_requirements IS NOT NULL)', name='ck_bodies_stage_requirements_not_null'),
        sa.CheckConstraint('(stock >= 0)', name='ck_bodies_stock_non_negative'),
        sa.PrimaryKeyConstraint('id', name='bodies_pkey'),
    )
    op.create_table(
        "catalog_guitar_gallery_revisions",
        sa.Column('revision_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('gallery', postgresql.JSONB(), nullable=False),
        sa.Column('baseline_gallery', postgresql.JSONB(), nullable=True),
        sa.CheckConstraint("((baseline_gallery IS NULL) OR (jsonb_typeof(baseline_gallery) = 'object'::text))", name='ck_guitar_gallery_revision_baseline_object'),
        sa.CheckConstraint("(jsonb_typeof(gallery) = 'object'::text)", name='ck_guitar_gallery_revision_object'),
        sa.PrimaryKeyConstraint('revision_id', name='pk_catalog_guitar_gallery_revisions'),
    )
    op.create_table(
        "catalog_media_assets",
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('revision_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('object_key', sa.Text(), nullable=False),
        sa.Column('mime_type', sa.String(length=64), nullable=False),
        sa.Column('byte_size', sa.BigInteger(), nullable=False),
        sa.Column('width', sa.Integer(), nullable=False),
        sa.Column('height', sa.Integer(), nullable=False),
        sa.Column('ready', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('created_by', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('((byte_size >= 1) AND (byte_size <= 5242880))', name='ck_catalog_media_assets_byte_size_range'),
        sa.CheckConstraint('(height > 0)', name='ck_catalog_media_assets_height_positive'),
        sa.CheckConstraint("mime_type IN ('image/jpeg', 'image/png', 'image/webp')", name='ck_catalog_media_assets_mime_type'),
        sa.CheckConstraint('(((width)::bigint * (height)::bigint) <= 16000000)', name='ck_catalog_media_assets_pixels_limit'),
        sa.CheckConstraint('(width > 0)', name='ck_catalog_media_assets_width_positive'),
        sa.PrimaryKeyConstraint('id', name='pk_catalog_media_assets'),
        sa.UniqueConstraint('object_key', name='uq_catalog_media_assets_object_key'),
    )
    op.create_table(
        "catalog_media_bindings",
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('resource_kind', sa.String(length=16), nullable=False),
        sa.Column('guitar_id', sa.Integer(), nullable=True),
        sa.Column('body_id', sa.Integer(), nullable=True),
        sa.Column('component_id', sa.Integer(), nullable=True),
        sa.Column('asset_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('public_url', sa.Text(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("((((resource_kind)::text = 'guitar'::text) AND (guitar_id IS NOT NULL) AND (body_id IS NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'body'::text) AND (guitar_id IS NULL) AND (body_id IS NOT NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'component'::text) AND (guitar_id IS NULL) AND (body_id IS NULL) AND (component_id IS NOT NULL)))", name='ck_catalog_media_bindings_canonical_reference'),
        sa.CheckConstraint("resource_kind IN ('guitar', 'body', 'component')", name='ck_catalog_media_bindings_resource_kind'),
        sa.PrimaryKeyConstraint('id', name='pk_catalog_media_bindings'),
    )
    op.create_table(
        "catalog_revision_events",
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('revision_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('actor_id', sa.Integer(), nullable=False),
        sa.Column('event_kind', sa.String(length=16), nullable=False),
        sa.Column('revision_version', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("event_kind IN ('created', 'saved', 'published', 'discarded', 'restored', 'rebased', 'image_uploaded')", name='ck_catalog_revision_events_event_kind'),
        sa.CheckConstraint('(revision_version >= 1)', name='ck_catalog_revision_events_revision_version_positive'),
        sa.PrimaryKeyConstraint('id', name='pk_catalog_revision_events'),
    )
    op.create_table(
        "catalog_revisions",
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('resource_kind', sa.String(length=16), nullable=False),
        sa.Column('code', sa.String(length=100), nullable=True),
        sa.Column('guitar_id', sa.Integer(), nullable=True),
        sa.Column('body_id', sa.Integer(), nullable=True),
        sa.Column('component_id', sa.Integer(), nullable=True),
        sa.Column('payload', postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column('initial_request_hash', sa.String(length=64), nullable=True),
        sa.Column('baseline_data', postgresql.JSONB(), nullable=True),
        sa.Column('baseline_stock', sa.Integer(), nullable=True),
        sa.Column('version', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.Column('status', sa.String(length=16), server_default=sa.text("'open'::character varying"), nullable=False),
        sa.Column('primary_asset_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('created_by', sa.Integer(), nullable=False),
        sa.Column('updated_by', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('publication_result', postgresql.JSONB(), nullable=True),
        sa.CheckConstraint('((baseline_stock IS NULL) OR (baseline_stock >= 0))', name='ck_catalog_revisions_baseline_stock_non_negative'),
        sa.CheckConstraint("(((guitar_id IS NULL) AND (body_id IS NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'guitar'::text) AND (guitar_id IS NOT NULL) AND (body_id IS NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'body'::text) AND (guitar_id IS NULL) AND (body_id IS NOT NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'component'::text) AND (guitar_id IS NULL) AND (body_id IS NULL) AND (component_id IS NOT NULL)))", name='ck_catalog_revisions_canonical_reference'),
        sa.CheckConstraint("((code IS NULL) OR ((code)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))", name='ck_catalog_revisions_code_lower_kebab'),
        sa.CheckConstraint("(((status)::text <> 'published'::text) OR (((((resource_kind)::text = 'guitar'::text) AND (guitar_id IS NOT NULL) AND (body_id IS NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'body'::text) AND (guitar_id IS NULL) AND (body_id IS NOT NULL) AND (component_id IS NULL)) OR (((resource_kind)::text = 'component'::text) AND (guitar_id IS NULL) AND (body_id IS NULL) AND (component_id IS NOT NULL))) AND (publication_result IS NOT NULL)))", name='ck_catalog_revisions_published_reference'),
        sa.CheckConstraint("resource_kind IN ('guitar', 'body', 'component')", name='ck_catalog_revisions_resource_kind'),
        sa.CheckConstraint("status IN ('open', 'published', 'discarded')", name='ck_catalog_revisions_status'),
        sa.CheckConstraint('(version >= 1)', name='ck_catalog_revisions_version_positive'),
        sa.PrimaryKeyConstraint('id', name='pk_catalog_revisions'),
    )
    op.create_table(
        "component_details",
        sa.Column('component_id', sa.Integer(), nullable=False),
        sa.Column('custom_guitar_id', sa.Integer(), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.CheckConstraint('(unit_price >= (0)::numeric)', name='ck_component_details_unit_price_non_negative'),
        sa.PrimaryKeyConstraint('component_id', 'custom_guitar_id', name='component_details_pkey'),
    )
    op.create_table(
        "components",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('code', sa.String(length=100), nullable=False),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('type', sa.String(), nullable=False),
        sa.Column('subtype', sa.String(), nullable=True),
        sa.Column('purchase_price', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('sale_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('net_price', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('stock', sa.Integer(), nullable=False),
        sa.Column('description', sa.String(), nullable=True),
        sa.Column('purchase_date', sa.Date(), nullable=True),
        sa.Column('brand', sa.String(), nullable=True),
        sa.Column('material', sa.String(), nullable=True),
        sa.Column('image_link', sa.String(), nullable=True),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('compatible_body_codes', sa.JSON(), server_default=sa.text("'[]'::json"), nullable=False),
        sa.CheckConstraint("((code)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)", name='ck_components_code_lower_kebab'),
        sa.CheckConstraint('(compatible_body_codes IS NOT NULL)', name='ck_components_compatible_body_codes_not_null'),
        sa.CheckConstraint('((net_price IS NULL) OR (net_price >= (0)::numeric))', name='ck_components_net_price_non_negative'),
        sa.CheckConstraint('((purchase_price IS NULL) OR (purchase_price >= (0)::numeric))', name='ck_components_purchase_price_non_negative'),
        sa.CheckConstraint('(sale_price >= (0)::numeric)', name='ck_components_sale_price_non_negative'),
        sa.CheckConstraint('(stock >= 0)', name='ck_components_stock_non_negative'),
        sa.PrimaryKeyConstraint('id', name='components_pkey'),
    )
    op.create_table(
        "custom_guitars",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('total_price', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.Column('display_name', sa.String(length=200), nullable=True),
        sa.Column('revision', sa.Integer(), server_default=sa.text('1'), nullable=False),
        sa.Column('status', sa.String(), server_default=sa.text("'draft'::character varying"), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('body_id', sa.Integer(), nullable=False),
        sa.CheckConstraint('(revision > 0)', name='ck_custom_guitars_revision_positive'),
        sa.CheckConstraint("status IN ('draft', 'ordered', 'archived')", name='ck_custom_guitars_status_allowed'),
        sa.CheckConstraint('(total_price >= (0)::numeric)', name='ck_custom_guitars_total_price_non_negative'),
        sa.PrimaryKeyConstraint('id', name='custom_guitars_pkey'),
    )
    op.create_table(
        "guitar_gallery_photos",
        sa.Column('guitar_id', sa.Integer(), nullable=False),
        sa.Column('photo_id', sa.String(length=80), nullable=False),
        sa.Column('position', sa.Integer(), nullable=False),
        sa.Column('asset_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('legacy_url', sa.Text(), nullable=True),
        sa.Column('alt_text', sa.String(length=200), server_default=sa.text("''::character varying"), nullable=False),
        sa.Column('is_cover', sa.Boolean(), nullable=False),
        sa.CheckConstraint('(((asset_id IS NOT NULL) AND (legacy_url IS NULL)) OR ((asset_id IS NULL) AND (legacy_url IS NOT NULL)))', name='ck_guitar_gallery_photos_origin_xor'),
        sa.CheckConstraint('(("position" >= 0) AND ("position" < 8))', name='ck_guitar_gallery_photos_position_range'),
        sa.PrimaryKeyConstraint('guitar_id', 'photo_id', name='pk_guitar_gallery_photos'),
        sa.UniqueConstraint('guitar_id', 'position', name='uq_guitar_gallery_photos_guitar_position'),
    )
    op.create_table(
        "guitars",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('code', sa.String(length=100), nullable=False),
        sa.Column('model', sa.String(), nullable=False),
        sa.Column('brand', sa.String(), nullable=False),
        sa.Column('description', sa.String(), nullable=True),
        sa.Column('purchase_price', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('sale_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('net_price', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('iva', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('liquidation_price', sa.Numeric(precision=12, scale=0), nullable=True),
        sa.Column('purchase_date', sa.Date(), nullable=True),
        sa.Column('wood_type', sa.String(), nullable=True),
        sa.Column('image_link', sa.String(), nullable=True),
        sa.Column('color', sa.String(), nullable=True),
        sa.Column('stock', sa.Integer(), nullable=False),
        sa.Column('is_custom', sa.Boolean(), server_default=sa.text('false'), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('fret_count', sa.Integer(), nullable=True),
        sa.CheckConstraint("((code)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)", name='ck_guitars_code_lower_kebab'),
        sa.CheckConstraint('(is_custom IS NOT NULL)', name='ck_guitars_is_custom_not_null'),
        sa.CheckConstraint('((iva IS NULL) OR (iva >= (0)::numeric))', name='ck_guitars_iva_non_negative'),
        sa.CheckConstraint('((liquidation_price IS NULL) OR (liquidation_price >= (0)::numeric))', name='ck_guitars_liquidation_price_non_negative'),
        sa.CheckConstraint('((net_price IS NULL) OR (net_price >= (0)::numeric))', name='ck_guitars_net_price_non_negative'),
        sa.CheckConstraint('((purchase_price IS NULL) OR (purchase_price >= (0)::numeric))', name='ck_guitars_purchase_price_non_negative'),
        sa.CheckConstraint('(sale_price >= (0)::numeric)', name='ck_guitars_sale_price_non_negative'),
        sa.CheckConstraint('(stock >= 0)', name='ck_guitars_stock_non_negative'),
        sa.PrimaryKeyConstraint('id', name='guitars_pkey'),
    )
    op.create_table(
        "order_details",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('order_id', sa.Integer(), nullable=False),
        sa.Column('guitar_id', sa.Integer(), nullable=True),
        sa.Column('custom_guitar_id', sa.Integer(), nullable=True),
        sa.Column('item_type', sa.String(length=32), nullable=False),
        sa.Column('item_code', sa.String(length=100), nullable=False),
        sa.Column('item_name', sa.String(length=200), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('line_total', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('total_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('configuration_snapshot', sa.JSON(), nullable=True),
        sa.CheckConstraint("item_type IN ('guitar', 'custom_build')", name='ck_order_details_item_type_allowed'),
        sa.CheckConstraint('(line_total >= (0)::numeric)', name='ck_order_details_line_total_non_negative'),
        sa.CheckConstraint('(NOT ((guitar_id IS NOT NULL) AND (custom_guitar_id IS NOT NULL)))', name='ck_order_details_one_legacy_reference'),
        sa.CheckConstraint('((quantity >= 1) AND (quantity <= 99))', name='ck_order_details_quantity_range'),
        sa.CheckConstraint('(total_price >= (0)::numeric)', name='ck_order_details_total_price_non_negative'),
        sa.CheckConstraint('(unit_price >= (0)::numeric)', name='ck_order_details_unit_price_non_negative'),
        sa.PrimaryKeyConstraint('id', name='order_details_pkey'),
    )
    op.create_table(
        "order_requests",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('idempotency_key', sa.String(length=128), nullable=False),
        sa.Column('request_hash', sa.String(length=64), nullable=False),
        sa.Column('order_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id', name='pk_order_requests'),
        sa.UniqueConstraint('user_id', 'idempotency_key', name='uq_order_requests_user_idempotency_key'),
    )
    op.create_table(
        "orders",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('order_date', sa.Date(), nullable=True),
        sa.Column('subtotal', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.Column('discount', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.Column('shipping', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.Column('tax', sa.Numeric(precision=12, scale=0), server_default=sa.text('0'), nullable=False),
        sa.Column('total_price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('currency', sa.String(length=3), server_default=sa.text("'CLP'::character varying"), nullable=False),
        sa.Column('address_snapshot', sa.JSON(), nullable=False),
        sa.Column('status', sa.String(), server_default=sa.text("'pending_payment'::character varying"), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('(address_snapshot IS NOT NULL)', name='ck_orders_address_snapshot_not_null'),
        sa.CheckConstraint("((currency)::text = 'CLP'::text)", name='ck_orders_currency_clp'),
        sa.CheckConstraint('(discount >= (0)::numeric)', name='ck_orders_discount_non_negative'),
        sa.CheckConstraint('(shipping >= (0)::numeric)', name='ck_orders_shipping_non_negative'),
        sa.CheckConstraint("status IN ('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled')", name='ck_orders_status_allowed'),
        sa.CheckConstraint('(subtotal >= (0)::numeric)', name='ck_orders_subtotal_non_negative'),
        sa.CheckConstraint('(tax >= (0)::numeric)', name='ck_orders_tax_non_negative'),
        sa.CheckConstraint('(total_price >= (0)::numeric)', name='ck_orders_total_price_non_negative'),
        sa.PrimaryKeyConstraint('id', name='orders_pkey'),
    )
    op.create_table(
        "reviews",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('guitar_id', sa.Integer(), nullable=False),
        sa.Column('rating', sa.Integer(), nullable=False),
        sa.Column('comment', sa.String(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('is_visible', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('((rating >= 1) AND (rating <= 5))', name='ck_reviews_rating_range'),
        sa.PrimaryKeyConstraint('id', name='reviews_pkey'),
        sa.UniqueConstraint('user_id', 'guitar_id', name='uq_reviews_user_guitar'),
    )
    op.create_table(
        "shipment_details",
        sa.Column('shipment_id', sa.Integer(), nullable=False),
        sa.Column('order_id', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('shipment_id', 'order_id', name='shipment_details_pkey'),
    )
    op.create_table(
        "shipments",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('shipment_date', sa.Date(), nullable=True),
        sa.Column('tracking_status', sa.String(), server_default=sa.text("'pending'::character varying"), nullable=False),
        sa.Column('delivery_date', sa.Date(), nullable=True),
        sa.Column('price', sa.Numeric(precision=12, scale=0), nullable=False),
        sa.Column('shipping_provider', sa.String(), nullable=True),
        sa.Column('is_immediate_delivery', sa.Boolean(), nullable=True),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('(price >= (0)::numeric)', name='ck_shipments_price_non_negative'),
        sa.CheckConstraint("tracking_status IN ('pending', 'preparing', 'shipped', 'delivered', 'cancelled')", name='ck_shipments_tracking_status_allowed'),
        sa.PrimaryKeyConstraint('id', name='shipments_pkey'),
    )
    op.create_table(
        "users",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('rut', sa.String(), nullable=False),
        sa.Column('first_name', sa.String(), nullable=False),
        sa.Column('last_name', sa.String(), nullable=False),
        sa.Column('email', sa.String(), nullable=False),
        sa.Column('hashed_password', sa.String(), nullable=False),
        sa.Column('phone', sa.String(), nullable=False),
        sa.Column('birth_date', sa.String(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('role', sa.String(length=24), server_default=sa.text("'user'::character varying"), nullable=False),
        sa.CheckConstraint('((email IS NOT NULL) AND (char_length((email)::text) > 0) AND (octet_length((email)::text) = char_length((email)::text)) AND (((email)::text COLLATE "C") !~ \'[[\\:space\\:][\\:cntrl\\:]]\'::text) AND (((email)::text COLLATE "C") = lower(((email)::text COLLATE "C"))))', name='ck_users_email_canonical'),
        sa.CheckConstraint("role IN ('user', 'catalog_manager', 'admin')", name='ck_users_role'),
        sa.PrimaryKeyConstraint('id', name='users_pkey'),
    )
    op.create_table(
        "wishlists",
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('guitar_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id', name='wishlists_pkey'),
        sa.UniqueConstraint('user_id', 'guitar_id', name='uq_wishlists_user_guitar'),
    )
    op.create_foreign_key('fk_addresses_user_id_users', 'addresses', 'users', ['user_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_gallery_revisions_revision_id', 'catalog_guitar_gallery_revisions', 'catalog_revisions', ['revision_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_assets_created_by_users', 'catalog_media_assets', 'users', ['created_by'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_assets_revision_id_catalog_revisions', 'catalog_media_assets', 'catalog_revisions', ['revision_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_bindings_asset_id_catalog_media_assets', 'catalog_media_bindings', 'catalog_media_assets', ['asset_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_bindings_body_id_bodies', 'catalog_media_bindings', 'bodies', ['body_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_bindings_component_id_components', 'catalog_media_bindings', 'components', ['component_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_media_bindings_guitar_id_guitars', 'catalog_media_bindings', 'guitars', ['guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revision_events_actor_id_users', 'catalog_revision_events', 'users', ['actor_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revision_events_revision_id_catalog_revisions', 'catalog_revision_events', 'catalog_revisions', ['revision_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revisions_body_id_bodies', 'catalog_revisions', 'bodies', ['body_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revisions_component_id_components', 'catalog_revisions', 'components', ['component_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revisions_created_by_users', 'catalog_revisions', 'users', ['created_by'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revisions_guitar_id_guitars', 'catalog_revisions', 'guitars', ['guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_catalog_revisions_updated_by_users', 'catalog_revisions', 'users', ['updated_by'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_component_details_component_id_component', 'component_details', 'components', ['component_id'], ['id'])
    op.create_foreign_key('fk_component_details_custom_guitar_id_restrict', 'component_details', 'custom_guitars', ['custom_guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_custom_guitars_body_id_bodies', 'custom_guitars', 'bodies', ['body_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_custom_guitars_user_id_users_restrict', 'custom_guitars', 'users', ['user_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_guitar_gallery_photos_asset_id_catalog_media_assets', 'guitar_gallery_photos', 'catalog_media_assets', ['asset_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_guitar_gallery_photos_guitar_id_guitars', 'guitar_gallery_photos', 'guitars', ['guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_order_details_custom_guitar_id_set_null', 'order_details', 'custom_guitars', ['custom_guitar_id'], ['id'], ondelete='SET NULL')
    op.create_foreign_key('fk_order_details_guitar_id_set_null', 'order_details', 'guitars', ['guitar_id'], ['id'], ondelete='SET NULL')
    op.create_foreign_key('fk_order_details_order_id_restrict', 'order_details', 'orders', ['order_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_order_requests_order_id_orders', 'order_requests', 'orders', ['order_id'], ['id'])
    op.create_foreign_key('fk_order_requests_user_id_users', 'order_requests', 'users', ['user_id'], ['id'])
    op.create_foreign_key('fk_orders_user_id_users', 'orders', 'users', ['user_id'], ['id'])
    op.create_foreign_key('fk_reviews_guitar_id_restrict', 'reviews', 'guitars', ['guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_reviews_user_id_restrict', 'reviews', 'users', ['user_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_shipment_details_order_id_restrict', 'shipment_details', 'orders', ['order_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_shipment_details_shipment_id_restrict', 'shipment_details', 'shipments', ['shipment_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_shipments_user_id_users_restrict', 'shipments', 'users', ['user_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_wishlists_guitar_id_restrict', 'wishlists', 'guitars', ['guitar_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key('fk_wishlists_user_id_restrict', 'wishlists', 'users', ['user_id'], ['id'], ondelete='RESTRICT')
    op.create_index('ix_addresses_commune', 'addresses', ['commune'], unique=False)
    op.create_index('ix_addresses_id', 'addresses', ['id'], unique=False)
    op.create_index('ix_addresses_region', 'addresses', ['region'], unique=False)
    op.create_index('ix_addresses_street_name', 'addresses', ['street_name'], unique=False)
    op.create_index('ix_addresses_user_created_at', 'addresses', ['user_id', 'created_at'], unique=False)
    op.create_index('ix_addresses_user_id', 'addresses', ['user_id'], unique=False)
    op.create_index('ix_bodies_code', 'bodies', ['code'], unique=True)
    op.create_index('ix_bodies_id', 'bodies', ['id'], unique=False)
    op.create_index('ix_catalog_media_assets_revision_id', 'catalog_media_assets', ['revision_id'], unique=False)
    op.create_index('ix_catalog_media_bindings_asset_id', 'catalog_media_bindings', ['asset_id'], unique=False)
    op.create_index('ix_catalog_revision_events_revision_id', 'catalog_revision_events', ['revision_id'], unique=False)
    op.create_index('ix_components_code', 'components', ['code'], unique=True)
    op.create_index('ix_components_id', 'components', ['id'], unique=False)
    op.create_index('ix_components_type_subtype', 'components', ['type', 'subtype'], unique=False)
    op.create_index('ix_components_type_subtype_active_stock', 'components', ['type', 'subtype', 'is_active', 'stock'], unique=False)
    op.create_index('ix_custom_guitars_body_id', 'custom_guitars', ['body_id'], unique=False)
    op.create_index('ix_custom_guitars_id', 'custom_guitars', ['id'], unique=False)
    op.create_index('ix_custom_guitars_status', 'custom_guitars', ['status'], unique=False)
    op.create_index('ix_guitars_brand', 'guitars', ['brand'], unique=False)
    op.create_index('ix_guitars_code', 'guitars', ['code'], unique=True)
    op.create_index('ix_guitars_id', 'guitars', ['id'], unique=False)
    op.create_index('ix_guitars_model', 'guitars', ['model'], unique=False)
    op.create_index('ix_order_details_item_code', 'order_details', ['item_code'], unique=False)
    op.create_index('ix_order_details_order_id', 'order_details', ['order_id'], unique=False)
    op.create_index('ix_order_requests_id', 'order_requests', ['id'], unique=False)
    op.create_index('ix_order_requests_order_id', 'order_requests', ['order_id'], unique=False)
    op.create_index('ix_order_requests_user_id', 'order_requests', ['user_id'], unique=False)
    op.create_index('ix_orders_id', 'orders', ['id'], unique=False)
    op.create_index('ix_orders_status', 'orders', ['status'], unique=False)
    op.create_index('ix_orders_user_created_at', 'orders', ['user_id', 'created_at'], unique=False)
    op.create_index('ix_orders_user_id', 'orders', ['user_id'], unique=False)
    op.create_index('ix_reviews_guitar_id', 'reviews', ['guitar_id'], unique=False)
    op.create_index('ix_reviews_guitar_visible_created_at', 'reviews', ['guitar_id', 'is_visible', 'created_at'], unique=False)
    op.create_index('ix_reviews_id', 'reviews', ['id'], unique=False)
    op.create_index('ix_reviews_user_created_at', 'reviews', ['user_id', 'created_at'], unique=False)
    op.create_index('ix_reviews_user_id', 'reviews', ['user_id'], unique=False)
    op.create_index('ix_shipments_id', 'shipments', ['id'], unique=False)
    op.create_index('ix_shipments_shipping_provider', 'shipments', ['shipping_provider'], unique=False)
    op.create_index('ix_shipments_tracking_status', 'shipments', ['tracking_status'], unique=False)
    op.create_index('ix_shipments_user_id', 'shipments', ['user_id'], unique=False)
    op.create_index('ix_users_email', 'users', ['email'], unique=True)
    op.create_index('ix_users_id', 'users', ['id'], unique=False)
    op.create_index('ix_users_rut', 'users', ['rut'], unique=True)
    op.create_index('ix_wishlists_guitar_id', 'wishlists', ['guitar_id'], unique=False)
    op.create_index('ix_wishlists_id', 'wishlists', ['id'], unique=False)
    op.create_index('ix_wishlists_user_created_at', 'wishlists', ['user_id', 'created_at'], unique=False)
    op.create_index('ix_wishlists_user_id', 'wishlists', ['user_id'], unique=False)
    op.create_index('uq_addresses_one_default_per_user', 'addresses', ['user_id'], unique=True, postgresql_where=sa.text('((is_active IS TRUE) AND (archived_at IS NULL))'))
    op.create_index('uq_catalog_media_bindings_body_id', 'catalog_media_bindings', ['body_id'], unique=True, postgresql_where=sa.text('(body_id IS NOT NULL)'))
    op.create_index('uq_catalog_media_bindings_component_id', 'catalog_media_bindings', ['component_id'], unique=True, postgresql_where=sa.text('(component_id IS NOT NULL)'))
    op.create_index('uq_catalog_media_bindings_guitar_id', 'catalog_media_bindings', ['guitar_id'], unique=True, postgresql_where=sa.text('(guitar_id IS NOT NULL)'))
    op.create_index('uq_catalog_revisions_open_body', 'catalog_revisions', ['body_id'], unique=True, postgresql_where=sa.text("(((status)::text = 'open'::text) AND (body_id IS NOT NULL))"))
    op.create_index('uq_catalog_revisions_open_component', 'catalog_revisions', ['component_id'], unique=True, postgresql_where=sa.text("(((status)::text = 'open'::text) AND (component_id IS NOT NULL))"))
    op.create_index('uq_catalog_revisions_open_guitar', 'catalog_revisions', ['guitar_id'], unique=True, postgresql_where=sa.text("(((status)::text = 'open'::text) AND (guitar_id IS NOT NULL))"))
    op.create_index('uq_catalog_revisions_open_kind_code', 'catalog_revisions', ['resource_kind', 'code'], unique=True, postgresql_where=sa.text("(((status)::text = 'open'::text) AND (code IS NOT NULL))"))
    op.create_index('uq_guitar_gallery_photos_guitar_asset_id', 'guitar_gallery_photos', ['guitar_id', 'asset_id'], unique=True, postgresql_where=sa.text('(asset_id IS NOT NULL)'))
    op.create_index('uq_guitar_gallery_photos_single_cover', 'guitar_gallery_photos', ['guitar_id'], unique=True, postgresql_where=sa.text('is_cover'))


def downgrade() -> None:
    op.drop_constraint('fk_wishlists_user_id_restrict', 'wishlists', type_="foreignkey")
    op.drop_constraint('fk_wishlists_guitar_id_restrict', 'wishlists', type_="foreignkey")
    op.drop_constraint('fk_shipments_user_id_users_restrict', 'shipments', type_="foreignkey")
    op.drop_constraint('fk_shipment_details_shipment_id_restrict', 'shipment_details', type_="foreignkey")
    op.drop_constraint('fk_shipment_details_order_id_restrict', 'shipment_details', type_="foreignkey")
    op.drop_constraint('fk_reviews_user_id_restrict', 'reviews', type_="foreignkey")
    op.drop_constraint('fk_reviews_guitar_id_restrict', 'reviews', type_="foreignkey")
    op.drop_constraint('fk_orders_user_id_users', 'orders', type_="foreignkey")
    op.drop_constraint('fk_order_requests_user_id_users', 'order_requests', type_="foreignkey")
    op.drop_constraint('fk_order_requests_order_id_orders', 'order_requests', type_="foreignkey")
    op.drop_constraint('fk_order_details_order_id_restrict', 'order_details', type_="foreignkey")
    op.drop_constraint('fk_order_details_guitar_id_set_null', 'order_details', type_="foreignkey")
    op.drop_constraint('fk_order_details_custom_guitar_id_set_null', 'order_details', type_="foreignkey")
    op.drop_constraint('fk_guitar_gallery_photos_guitar_id_guitars', 'guitar_gallery_photos', type_="foreignkey")
    op.drop_constraint('fk_guitar_gallery_photos_asset_id_catalog_media_assets', 'guitar_gallery_photos', type_="foreignkey")
    op.drop_constraint('fk_custom_guitars_user_id_users_restrict', 'custom_guitars', type_="foreignkey")
    op.drop_constraint('fk_custom_guitars_body_id_bodies', 'custom_guitars', type_="foreignkey")
    op.drop_constraint('fk_component_details_custom_guitar_id_restrict', 'component_details', type_="foreignkey")
    op.drop_constraint('fk_component_details_component_id_component', 'component_details', type_="foreignkey")
    op.drop_constraint('fk_catalog_revisions_updated_by_users', 'catalog_revisions', type_="foreignkey")
    op.drop_constraint('fk_catalog_revisions_guitar_id_guitars', 'catalog_revisions', type_="foreignkey")
    op.drop_constraint('fk_catalog_revisions_created_by_users', 'catalog_revisions', type_="foreignkey")
    op.drop_constraint('fk_catalog_revisions_component_id_components', 'catalog_revisions', type_="foreignkey")
    op.drop_constraint('fk_catalog_revisions_body_id_bodies', 'catalog_revisions', type_="foreignkey")
    op.drop_constraint('fk_catalog_revision_events_revision_id_catalog_revisions', 'catalog_revision_events', type_="foreignkey")
    op.drop_constraint('fk_catalog_revision_events_actor_id_users', 'catalog_revision_events', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_bindings_guitar_id_guitars', 'catalog_media_bindings', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_bindings_component_id_components', 'catalog_media_bindings', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_bindings_body_id_bodies', 'catalog_media_bindings', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_bindings_asset_id_catalog_media_assets', 'catalog_media_bindings', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_assets_revision_id_catalog_revisions', 'catalog_media_assets', type_="foreignkey")
    op.drop_constraint('fk_catalog_media_assets_created_by_users', 'catalog_media_assets', type_="foreignkey")
    op.drop_constraint('fk_catalog_gallery_revisions_revision_id', 'catalog_guitar_gallery_revisions', type_="foreignkey")
    op.drop_constraint('fk_addresses_user_id_users', 'addresses', type_="foreignkey")
    op.drop_table('wishlists')
    op.drop_table('users')
    op.drop_table('shipments')
    op.drop_table('shipment_details')
    op.drop_table('reviews')
    op.drop_table('orders')
    op.drop_table('order_requests')
    op.drop_table('order_details')
    op.drop_table('guitars')
    op.drop_table('guitar_gallery_photos')
    op.drop_table('custom_guitars')
    op.drop_table('components')
    op.drop_table('component_details')
    op.drop_table('catalog_revisions')
    op.drop_table('catalog_revision_events')
    op.drop_table('catalog_media_bindings')
    op.drop_table('catalog_media_assets')
    op.drop_table('catalog_guitar_gallery_revisions')
    op.drop_table('bodies')
    op.drop_table('addresses')
