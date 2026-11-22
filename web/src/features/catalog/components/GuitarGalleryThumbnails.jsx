import { useLayoutEffect, useRef } from "react";
import ProductImage from "../../../shared/ui/ProductImage.jsx";
import styles from "./GuitarGallery.module.css";

export default function GuitarGalleryThumbnails({ photos, index, onIndexChange, productName, inViewer = false }) {
  const stripRef = useRef(null);
  const activeRef = useRef(null);
  const photoCount = photos.length;

  useLayoutEffect(() => {
    if (!inViewer || !stripRef.current || !activeRef.current) return;
    const strip = stripRef.current;
    const stripBounds = strip.getBoundingClientRect();
    const activeBounds = activeRef.current.getBoundingClientRect();
    const stripStyle = getComputedStyle(strip);
    const visibleLeft = stripBounds.left + (Number.parseFloat(stripStyle.paddingLeft) || 0);
    const visibleRight = stripBounds.right - (Number.parseFloat(stripStyle.paddingRight) || 0);
    if (activeBounds.left < visibleLeft) {
      strip.scrollLeft += activeBounds.left - visibleLeft;
    } else if (activeBounds.right > visibleRight) {
      strip.scrollLeft += activeBounds.right - visibleRight;
    }
  }, [inViewer, index, photoCount]);

  if (photoCount <= 1) return null;

  return (
    <div
      ref={stripRef}
      className={inViewer ? `${styles.thumbnails} ${styles.viewerThumbnails}` : styles.thumbnails}
      role="group"
      aria-label={`Seleccionar foto de ${productName}`}
    >
      {photos.map((photo, photoIndex) => {
        const selected = photoIndex === index;
        const number = `Ver foto ${photoIndex + 1} de ${photoCount}`;
        const description = inViewer ? photo.altText?.trim() : "";
        return (
          <button
            key={photo.id}
            ref={selected ? activeRef : null}
            type="button"
            className={styles.thumbnail}
            aria-label={description ? `${number}: ${description}` : number}
            aria-pressed={selected}
            onClick={() => onIndexChange(photoIndex)}
          >
            <span className={styles.thumbnailVisual} aria-hidden="true">
              <ProductImage
                src={photo.url}
                alt=""
                fallbackLabel="Miniatura no disponible"
                className={styles.thumbnailImage}
                loading="lazy"
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}
