import { Icon } from "@iconify/react";
import { useId, useState } from "react";
import { formatDate, formatPrice } from "../../../../utils/common.js";
import { resolveCustomizerAsset } from "../../../customizer/assets/customizerAssetManifest.js";
import {
  catalogInventorySupportsCustomizerThumbnail,
  catalogInventoryImageKey,
  catalogInventoryImageSource,
} from "../model/catalogInventoryImageSource.js";

const CATEGORY_LABELS = Object.freeze({
  guitar: "Guitarra",
  body: "Cuerpo",
  neck: "Mástil",
  headstock: "Clavijero",
  frets: "Trastes",
  pickup: "Pastilla",
  electronics: "Electrónica",
  potentiometer: "Potenciómetro",
  jack: "Jack",
  bridge: "Puente",
});

const PUBLICATION_PRESENTATION = Object.freeze({
  draft: { label: "Borrador", className: "is-draft" },
  published: { label: "Publicado", className: "is-published" },
  inactive: { label: "Inactivo", className: "is-inactive" },
});

export default function AdminCatalogCard({
  item,
  canManageCatalog,
  onEdit,
  onToggleAvailability,
  availabilityBusy = false,
}) {
  const headingId = useId();
  const [failedImage, setFailedImage] = useState(null);
  const [hintOpen, setHintOpen] = useState(false);
  const imageKey = catalogInventoryImageKey(item);
  const asset = catalogInventorySupportsCustomizerThumbnail(item)
    ? resolveCustomizerAsset(item.category, item.code)
    : null;
  const imageSource = catalogInventoryImageSource(item, asset, failedImage);
  const title =
    item.name ?? (item.draft ? "Borrador sin nombre" : "Nombre no disponible");
  const publication = PUBLICATION_PRESENTATION[item.publicationState];
  const identity = item.code ?? item.revisionId;
  const canEdit = item.revisionId !== null || item.code !== null;
  const pendingValueLabel = item.draft ? "Pendiente" : "No disponible";
  const canToggleAvailability =
    canManageCatalog &&
    typeof onToggleAvailability === "function" &&
    item.code !== null &&
    (item.publicationState === "published" || item.publicationState === "inactive");
  const availabilityLabel =
    item.publicationState === "inactive" ? "Habilitar" : "Deshabilitar";
  const availabilityHintId = `${headingId}-availability-hint`;
  const availabilityBlocked = item.hasPendingChanges === true;

  return (
    <article className="catalog-admin-card" aria-labelledby={headingId}>
      <div className="catalog-admin-card__image">
        {imageSource ? (
          <img
            src={imageSource}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailedImage({ itemKey: imageKey, source: imageSource })}
          />
        ) : (
          <div
            className="catalog-admin-card__placeholder"
            role="img"
            aria-label={`Sin imagen disponible para ${title}`}
          >
            <span>Sin imagen</span>
          </div>
        )}
      </div>

      <div className="catalog-admin-card__body">
        <div className="catalog-admin-card__status-row">
          <span
            className={`catalog-admin-badge ${publication.className}`}
          >
            {publication.label}
          </span>
          {item.hasPendingChanges ? (
            <span className="catalog-admin-pending">Cambios pendientes</span>
          ) : null}
        </div>

        <h3 id={headingId}>{title}</h3>
        <p className="catalog-admin-card__meta">
          {item.category ? CATEGORY_LABELS[item.category] : "Categoría no informada"}
          {item.brand ? ` · ${item.brand}` : ""}
        </p>
        {identity ? (
          <p className="catalog-admin-card__identity">
            <span>{item.code ? "Código" : "Borrador"}</span>
            <code>{identity}</code>
          </p>
        ) : null}

        <dl className="catalog-admin-card__facts">
          <div>
            <dt>Precio</dt>
            <dd>
              {item.salePrice === null
                ? pendingValueLabel
                : formatPrice(item.salePrice)}
            </dd>
          </div>
          <div>
            <dt>Stock</dt>
            <dd>{item.stock === null ? pendingValueLabel : item.stock}</dd>
          </div>
        </dl>

        <div
          className="catalog-admin-card__updated-row"
          onKeyDown={(event) => {
            if (event.key === "Escape") setHintOpen(false);
          }}
        >
          <p className="catalog-admin-card__updated">
            {item.updatedAt
              ? `Actualizado el ${formatDate(item.updatedAt)}`
              : "Sin fecha de actualización disponible"}
          </p>
          {canToggleAvailability && availabilityBlocked ? (
            <>
              <button
                className="catalog-admin-card__hint-trigger"
                type="button"
                aria-label="Por qué no se puede cambiar la disponibilidad"
                aria-expanded={hintOpen}
                aria-controls={availabilityHintId}
                onClick={() => setHintOpen((open) => !open)}
                onBlur={() => setHintOpen(false)}
              >
                <Icon icon="mdi:information-outline" aria-hidden="true" />
              </button>
              <p
                id={availabilityHintId}
                className={`catalog-admin-card__hint${hintOpen ? " is-open" : ""}`}
              >
                Publica o descarta los cambios pendientes para cambiar la disponibilidad.
              </p>
            </>
          ) : null}
        </div>

        {canManageCatalog ? (
          <div className="catalog-admin-card__actions">
            <button
              className="catalog-admin-control catalog-admin-edit"
              type="button"
              disabled={!canEdit}
              aria-label={`Editar ${title}`}
              onClick={() => onEdit(item)}
            >
              Editar
            </button>
            {canToggleAvailability ? (
              <button
                className={`catalog-admin-control catalog-admin-availability ${
                  item.publicationState === "inactive" ? "is-enable" : "is-disable"
                }`}
                type="button"
                disabled={availabilityBlocked || availabilityBusy}
                aria-describedby={availabilityBlocked ? availabilityHintId : undefined}
                aria-label={`${availabilityLabel} ${title}`}
                onClick={() => onToggleAvailability(item)}
              >
                {availabilityBusy ? "Guardando…" : availabilityLabel}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
