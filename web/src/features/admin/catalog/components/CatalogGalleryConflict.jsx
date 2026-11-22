import styles from "../styles/CatalogGallery.module.css";
import { catalogPreviewSource } from "../model/catalogPreviewSource.js";

function GallerySource({ label, gallery }) {
  const photos = gallery?.photos ?? [];
  return (
    <section className={styles.conflictSource} aria-label={label}>
      <h4>{label}</h4>
      {!gallery ? <p className={styles.hint}>Galería no disponible en esta lectura.</p> : null}
      {gallery && photos.length === 0 ? <p className={styles.hint}>Sin fotos.</p> : null}
      {photos.length > 0 ? (
        <ol className={styles.conflictPhotos}>
          {photos.map((photo, index) => {
            const src = catalogPreviewSource(photo);
            const cover = gallery.coverId === photo.id;
            return (
              <li key={`${label}-${photo.id}`}>
                {src ? <img alt={photo.altText || `Foto ${index + 1}`} loading="lazy" src={src} /> : null}
                <span>{index + 1}. {photo.altText || "Sin descripción"}{cover ? " · portada" : ""}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}

export default function CatalogGalleryConflict({
  baseline,
  live,
  draft,
  proposed,
  choice = null,
  onChoice,
  disabled = false,
  needsChoice = true,
  blockedMessage = "",
}) {
  return (
    <section className={styles.conflict} aria-labelledby="catalog-gallery-conflict-title">
      <h3 id="catalog-gallery-conflict-title">Galería</h3>
      <p>Las fotos, su orden y la portada se resuelven como una sola propuesta.</p>
      <div className={styles.conflictGrid}>
        <GallerySource label="Base" gallery={baseline} />
        <GallerySource label="Publicado actual" gallery={live} />
        <GallerySource label="Borrador actual" gallery={draft} />
        <GallerySource label="Mi propuesta" gallery={proposed} />
      </div>
      {blockedMessage ? (
        <p className={styles.hint} role="alert">{blockedMessage}</p>
      ) : needsChoice ? (
        <fieldset className={styles.choice}>
          <legend>Elige qué galería conservar</legend>
          <label>
            <input type="radio" name="catalog-gallery-choice" checked={choice === "current"} disabled={disabled} onChange={() => onChoice("current")} />
            <span>Publicado actual</span>
          </label>
          <label>
            <input type="radio" name="catalog-gallery-choice" checked={choice === "draft"} disabled={disabled} onChange={() => onChoice("draft")} />
            <span>Borrador actual</span>
          </label>
          <label>
            <input type="radio" name="catalog-gallery-choice" checked={choice === "proposed"} disabled={disabled} onChange={() => onChoice("proposed")} />
            <span>Mi propuesta</span>
          </label>
        </fieldset>
      ) : (
        <p className={styles.hint} role="status">No hay diferencias entre las galerías; se conservará el último borrador guardado.</p>
      )}
    </section>
  );
}
