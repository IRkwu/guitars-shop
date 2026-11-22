import styles from "../styles/CatalogGallery.module.css";
import { galleryEqual } from "../../../../shared/model/guitarGallery.js";
import { catalogPreviewSource } from "../model/catalogPreviewSource.js";

const imageSource = (photo, controller) => {
  const local = controller?.pendingFiles?.find((entry) => entry.id === photo.id)?.previewUrl;
  return catalogPreviewSource(photo, local);
};

const galleryState = ({ gallery, savedGallery, revision, controller }) => {
  if (controller?.hasLocalFile) return "Vista previa local sin subir; no forma parte de la propuesta guardada.";
  if (revision?.status === "published") return "Galería publicada.";
  if (gallery && savedGallery && !galleryEqual(gallery, savedGallery)) {
    return "Propuesta sin guardar; se aplicará al guardar y publicar el borrador.";
  }
  if (revision?.status === "open" && revision.version >= 1) return "Galería guardada en el borrador; pendiente de publicar.";
  return "Galería propuesta para el nuevo borrador.";
};

export default function CatalogGallerySummary({
  gallery = null,
  savedGallery = null,
  revision,
  controller = null,
  productName = "Guitarra",
  onEdit,
  readOnly = false,
}) {
  const photos = gallery?.photos ?? [];
  const status = galleryState({ gallery, savedGallery, revision, controller });

  return (
    <section className={`${styles.summary} ${styles.reviewSummary}`} aria-labelledby="catalog-gallery-summary-title">
      <div className={styles.heading}>
        <div>
          <h3 id="catalog-gallery-summary-title">Galería</h3>
          <p className={styles.hint}>{photos.length} de 8 fotos · {status}</p>
        </div>
        {onEdit ? (
          <button className="catalog-admin-control" onClick={onEdit} type="button">
            {readOnly ? "Ver galería" : "Editar galería"}
          </button>
        ) : null}
      </div>
      {photos.length === 0 ? (
        <p className={styles.empty}>Sin fotos en la propuesta.</p>
      ) : (
        <ol className={styles.summaryGrid}>
          {photos.map((photo, index) => {
            const isCover = photo.id === gallery.coverId;
            const source = imageSource(photo, controller);
            return (
              <li className={styles.summaryCard} key={photo.id}>
                <div className={styles.summaryImageFrame}>
                  {source ? (
                    <img
                      alt={photo.altText || `Foto ${index + 1} de ${productName}`}
                      className={styles.previewImage}
                      loading="lazy"
                      src={source}
                    />
                  ) : <span className={styles.noPreview}>Vista previa no disponible</span>}
                  {isCover ? <span className={styles.coverBadge}>✓ Portada</span> : null}
                </div>
                <div className={styles.summaryDetails}>
                  <strong>Foto {index + 1}{isCover ? " · portada" : ""}</strong>
                  <span>{photo.altText || "Sin descripción alternativa"}</span>
                  <span>{photo.asset ? "Activo privado del borrador" : "Imagen pública heredada"}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
