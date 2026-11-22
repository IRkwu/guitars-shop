import { useState } from "react";
import { Link } from "react-router-dom";
import { routeBuilders } from "../../../app/routes.js";
import { useCart } from "../../cart/hooks/useCart.js";
import { cartStatusLabel } from "../../cart/model/cartPresentation.js";
import WishlistButton from "../../wishlist/components/WishlistButton.jsx";
import { formatAvailableStock, formatPrice } from "../../../utils/common.js";
import styles from "./ProductCard.module.css";
import brandStyles from "../../../shared/ui/ProductBrand.module.css";

const getCartLine = (product) => ({
  itemType: "guitar",
  itemCode: product.code,
  display: {
    brand: product.brand,
    imageUrl: product.imageUrl,
    model: product.model,
    name: product.name,
  },
});

export default function ProductCard({ product }) {
  const [failedImageUrl, setFailedImageUrl] = useState(null);
  const { addToCart, isCartReady, cartStatus } = useCart();
  const hasStock = product.stockAvailable !== null && product.stockAvailable > 0;
  const hasPrice = Number.isSafeInteger(product.priceClp);
  const canAddToCart = hasStock && hasPrice && isCartReady;

  const handleAddToCart = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!canAddToCart) return;
    addToCart(getCartLine(product));
  };

  return (
    <article className={`catalog-product-card ${styles.root}`}>
      <div className={styles.mediaShell}>
        <Link
          className={styles.mediaLink}
          to={routeBuilders.guitarDetail(product.code)}
          aria-label={"Ver " + product.name}
        >
          <div className="catalog-product-card__media">
            {product.imageUrl && failedImageUrl !== product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt={product.name}
                loading="lazy"
                onError={() => setFailedImageUrl(product.imageUrl)}
              />
            ) : (
              <span aria-hidden="true">Sin imagen</span>
            )}
          </div>
        </Link>
        <WishlistButton code={product.code} summary={product} iconOnly />
      </div>

      <Link
        className="catalog-product-card__link"
        to={routeBuilders.guitarDetail(product.code)}
        aria-label={"Ver " + product.name}
      >
        <div className="catalog-product-card__content">
          {product.brand ? <p className={brandStyles.label}>{product.brand}</p> : null}
          <h2>{product.name}</h2>
          <div className="catalog-product-card__price">
            {hasPrice ? <strong>{formatPrice(product.priceClp)}</strong> : <span>Precio no disponible</span>}
          </div>
          <span className="catalog-product-card__stock" role="status">
            {hasStock ? formatAvailableStock(product.stockAvailable) : product.stockAvailable === 0 ? "Agotada" : "Disponibilidad no disponible"}
          </span>
        </div>
      </Link>

      <div className="catalog-product-card__footer">
        <button
          type="button"
          className="catalog-product-card__action"
          onClick={handleAddToCart}
          disabled={!canAddToCart}
          title={!isCartReady ? "Carrito " + cartStatusLabel(cartStatus) : undefined}
        >
          {product.stockAvailable === 0 ? "Agotada" : canAddToCart ? "Agregar al carrito" : "No disponible"}
        </button>
      </div>
    </article>
  );
}
