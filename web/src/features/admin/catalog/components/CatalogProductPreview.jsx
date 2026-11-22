import ProductImage from "../../../../shared/ui/ProductImage.jsx";
import { env } from "../../../../shared/config/env.js";

const resolveImageSource = ({ asset, imageLink, localPreviewUrl }) => {
  if (typeof localPreviewUrl === "string" && localPreviewUrl.startsWith("blob:")) {
    return localPreviewUrl;
  }
  if (
    asset &&
    typeof asset.id === "string" &&
    asset.previewPath === `/api/v1/admin/catalog/media/${asset.id}`
  ) {
    return `${env.apiBaseUrl}${asset.previewPath}`;
  }
  return typeof imageLink === "string" && imageLink.trim() ? imageLink.trim() : null;
};

export default function CatalogProductPreview({
  asset = null,
  imageLink = null,
  localPreviewUrl = null,
  title = "Producto de catálogo",
  status = "",
}) {
  const src = resolveImageSource({ asset, imageLink, localPreviewUrl });
  const alt = localPreviewUrl
    ? `Vista previa local de ${title}`
    : `Imagen de ${title}`;

  return (
    <figure className="catalog-product-preview">
      <ProductImage
        alt={alt}
        className="catalog-product-preview__image"
        fallbackLabel={`Imagen no disponible para ${title}`}
        loading="lazy"
        src={src}
      />
      <figcaption className="catalog-product-preview__caption">
        <strong>{title}</strong>
        {status ? <span>{status}</span> : null}
      </figcaption>
    </figure>
  );
}
