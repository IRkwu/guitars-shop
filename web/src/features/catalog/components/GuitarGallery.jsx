import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import ProductImage from "../../../shared/ui/ProductImage.jsx";
import { nextGalleryIndex } from "../../../shared/model/guitarGallery.js";
import { useGallerySwipe } from "../hooks/useGallerySwipe.js";
import GuitarGalleryDialog from "./GuitarGalleryDialog.jsx";
import GuitarGalleryThumbnails from "./GuitarGalleryThumbnails.jsx";
import styles from "./GuitarGallery.module.css";

const galleryPhotos = (gallery) =>
  Array.isArray(gallery?.photos) ? gallery.photos : [];

const initialGalleryIndex = (gallery, photos) => {
  const coverIndex = photos.findIndex((photo) => photo.id === gallery?.coverId);
  return coverIndex >= 0 ? coverIndex : 0;
};

export default function GuitarGallery({ gallery, productBrand, productName, productCode }) {
  const photos = galleryPhotos(gallery);
  const [selectedIndex, setSelectedIndex] = useState(() =>
    initialGalleryIndex(gallery, photos)
  );
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const suppressSwipeClickRef = useRef(false);
  const triggerRef = useRef(null);
  const location = useLocation();
  const index = nextGalleryIndex(selectedIndex, 0, photos.length);
  const activePhoto = photos[index] ?? null;

  useEffect(() => {
    setSelectedIndex((current) => nextGalleryIndex(current, 0, photos.length));
  }, [photos.length]);

  const selectIndex = useCallback((nextIndex) => {
    setSelectedIndex(nextGalleryIndex(nextIndex, 0, photos.length));
  }, [photos.length]);

  const handleInlineSwipe = useCallback((delta) => {
    suppressSwipeClickRef.current = true;
    selectIndex(index + delta);
  }, [index, selectIndex]);
  const swipeHandlers = useGallerySwipe(handleInlineSwipe);

  const handleInlinePointerDown = useCallback((event) => {
    if (event.isPrimary !== false) suppressSwipeClickRef.current = false;
    swipeHandlers.onPointerDown(event);
  }, [swipeHandlers]);

  const handleInlineClickCapture = useCallback((event) => {
    if (!suppressSwipeClickRef.current || event.detail === 0) return;
    suppressSwipeClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const activeAlt = activePhoto?.altText?.trim() || `${productName}, foto ${index + 1}`;

  return (
    <section
      className={styles.gallery}
      role="region"
      aria-label={`Fotos de ${productName}`}
    >
      <div className={styles.frame} data-gallery-frame>
        {activePhoto ? (
          <button
            ref={triggerRef}
            type="button"
            className={styles.mainTrigger}
            aria-label={`Ampliar foto ${index + 1} de ${productName}`}
            aria-haspopup="dialog"
            aria-expanded={isViewerOpen}
            onPointerDown={handleInlinePointerDown}
            onPointerUp={swipeHandlers.onPointerUp}
            onPointerCancel={swipeHandlers.onPointerCancel}
            onClickCapture={handleInlineClickCapture}
            onClick={() => setIsViewerOpen(true)}
          >
            <ProductImage
              src={activePhoto.url}
              alt={activeAlt}
              fallbackLabel={activeAlt}
              className={styles.image}
              loading="eager"
            />
          </button>
        ) : (
          <ProductImage
            src={null}
            alt=""
            fallbackLabel="Sin fotos disponibles"
            className={styles.image}
          />
        )}
      </div>

      {photos.length > 0 ? (
        <span className={styles.photoCount}>
          Foto {index + 1} de {photos.length}
        </span>
      ) : null}

      <GuitarGalleryThumbnails
        photos={photos}
        index={index}
        onIndexChange={selectIndex}
        productName={productName}
      />

      <GuitarGalleryDialog
        open={isViewerOpen}
        photos={photos}
        index={index}
        onIndexChange={selectIndex}
        onClose={() => setIsViewerOpen(false)}
        productBrand={productBrand}
        productName={productName}
        triggerRef={triggerRef}
        routeKey={location.key || productCode}
      />
    </section>
  );
}
