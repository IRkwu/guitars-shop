import { useEffect, useState } from "react";

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

const normalizeSource = (source) =>
  typeof source === "string" && source.trim() ? source.trim() : null;

export default function ProductImage({
  alt = "",
  className,
  fallbackLabel = "Imagen no disponible",
  loading,
  src,
}) {
  const normalizedSource = normalizeSource(src);
  const [failedSource, setFailedSource] = useState(null);

  useEffect(() => {
    setFailedSource(null);
  }, [normalizedSource]);

  if (!normalizedSource || failedSource === normalizedSource) {
    return (
      <div
        className={mergeClasses(className, "product-image--fallback")}
        role="img"
        aria-label={fallbackLabel}
      >
        <span aria-hidden="true">Sin imagen</span>
      </div>
    );
  }

  return (
    <img
      src={normalizedSource}
      alt={alt}
      className={className}
      loading={loading}
      decoding="async"
      onError={() => setFailedSource(normalizedSource)}
    />
  );
}
