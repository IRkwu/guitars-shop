import { useCallback, useRef } from "react";
import { gallerySwipeDelta } from "../../../shared/model/guitarGallery.js";

export function useGallerySwipe(onSwipe) {
  const pointerRef = useRef(null);

  const onPointerDown = useCallback((event) => {
    const activePointer = pointerRef.current;
    if (
      (activePointer && activePointer.pointerId !== event.pointerId) ||
      event.isPrimary === false
    ) {
      pointerRef.current = null;
      return;
    }
    pointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
  }, []);

  const onPointerUp = useCallback((event) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    const delta = gallerySwipeDelta(start, {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
    if (delta !== 0) onSwipe(delta);
  }, [onSwipe]);

  const onPointerCancel = useCallback(() => {
    pointerRef.current = null;
  }, []);

  return { onPointerDown, onPointerUp, onPointerCancel };
}
