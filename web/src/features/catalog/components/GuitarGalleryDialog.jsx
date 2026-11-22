import { useCallback } from "react";
import Dialog from "../../../shared/ui/Dialog.jsx";
import brandStyles from "../../../shared/ui/ProductBrand.module.css";
import ProductImage from "../../../shared/ui/ProductImage.jsx";
import { nextGalleryIndex } from "../../../shared/model/guitarGallery.js";
import { useGallerySwipe } from "../hooks/useGallerySwipe.js";
import GuitarGalleryThumbnails from "./GuitarGalleryThumbnails.jsx";
import styles from "./GuitarGallery.module.css";

const isEditableTarget = (target) => {
  if (!(target instanceof Element)) return false;
  return (
    target.isContentEditable ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)
  );
};

function ViewerArrow({ direction, disabled, onClick }) {
  const previous = direction === "previous";
  return (
    <button
      type="button"
      className={styles.viewerButton}
      aria-label={previous ? "Foto anterior" : "Foto siguiente"}
      aria-disabled={disabled}
      onClick={onClick}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={previous ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
      </svg>
    </button>
  );
}

export default function GuitarGalleryDialog({
  open,
  photos,
  index,
  onIndexChange,
  onClose,
  productBrand,
  productName,
  triggerRef,
  routeKey,
}) {
  const photoCount = photos.length;
  const activePhoto = photos[index] ?? null;
  const hasNavigation = photoCount > 1;
  const movePhoto = useCallback((delta) => {
    const nextIndex = nextGalleryIndex(index, delta, photoCount);
    if (nextIndex !== index) onIndexChange(nextIndex);
  }, [index, onIndexChange, photoCount]);
  const swipeHandlers = useGallerySwipe(movePhoto);

  const handleKeyDown = useCallback((event) => {
    if (
      !hasNavigation ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      isEditableTarget(event.target)
    ) {
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      movePhoto(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      movePhoto(1);
    }
  }, [hasNavigation, movePhoto]);

  if (!activePhoto) return null;

  const caption = activePhoto.altText?.trim();
  const activeAlt = caption || `${productName}, foto ${index + 1}`;

  return (
    <Dialog
      open={open}
      title={`Fotos de ${productName}`}
      className={styles.viewer}
      onClose={onClose}
      onKeyDown={handleKeyDown}
      routeKey={routeKey}
      triggerRef={triggerRef}
      renderHeader={({ close, closeButtonRef, title, titleId }) => (
        <header className={styles.viewerHeader}>
          <div>
            {productBrand ? <p className={brandStyles.label}>{productBrand}</p> : null}
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className={`${styles.viewerButton} ${styles.viewerClose}`}
            aria-label="Cerrar visor de fotos"
            data-dialog-close="true"
            onClick={close}
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
      )}
    >
      <div className={styles.viewerMedia} data-has-navigation={hasNavigation}>
        <div className={styles.viewerFrame} data-gallery-viewer-frame {...swipeHandlers}>
          <ProductImage
            src={activePhoto.url}
            alt={activeAlt}
            fallbackLabel={activeAlt}
            className={styles.image}
            loading="eager"
          />
        </div>
        {hasNavigation ? (
          <div className={styles.viewerArrows}>
            <ViewerArrow direction="previous" disabled={index === 0} onClick={() => movePhoto(-1)} />
            <ViewerArrow direction="next" disabled={index === photoCount - 1} onClick={() => movePhoto(1)} />
          </div>
        ) : null}
      </div>
      <footer className={styles.viewerFooter} data-gallery-controls>
        <div className={styles.viewerDescription} role="status" aria-atomic="true">
          {caption ? <span className={styles.viewerCaption}>{caption}</span> : null}
          <span className={styles.viewerCount}>Foto {index + 1} de {photoCount}</span>
        </div>
        <GuitarGalleryThumbnails
          photos={photos}
          index={index}
          onIndexChange={onIndexChange}
          productName={productName}
          inViewer
        />
      </footer>
    </Dialog>
  );
}
