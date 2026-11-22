import { Link, useParams } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import Footer from "../../../components/Footer.jsx";
import { useCart } from "../../cart/hooks/useCart.js";
import { cartStatusLabel } from "../../cart/model/cartPresentation.js";
import WishlistButton from "../../wishlist/components/WishlistButton.jsx";
import PublicReviewsSection from "../../reviews/components/PublicReviewsSection.jsx";
import { formatPrice } from "../../../utils/common.js";
import ContentGrid from "../../../shared/ui/layout/ContentGrid.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PageShell from "../../../shared/ui/layout/PageShell.jsx";
import GuitarGallery from "../components/GuitarGallery.jsx";
import {
  isCatalogUnavailableError,
  useCatalogProduct,
} from "../hooks/useCatalog.js";
import "../styles/catalog.css";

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

function DetailState({ children, busy = false, tone = "" }) {
  return (
    <PageShell as="main" className={"catalog-detail__state " + tone} aria-busy={busy}>
      {children}
    </PageShell>
  );
}

function DetailLoading() {
  return (
    <>
      <p role="status">Cargando producto…</p>
      <div className="catalog-detail__layout catalog-detail-loading" aria-hidden="true">
        <div className="catalog-detail-loading__media" />
        <div className="catalog-detail-loading__content">
          <span className="catalog-detail-loading__eyebrow" />
          <span className="catalog-detail-loading__title" />
          <span className="catalog-detail-loading__code" />
          <span className="catalog-detail-loading__description" />
          <div className="catalog-detail-loading__specs">
            <div>
              <span />
              <span />
            </div>
            <div>
              <span />
              <span />
            </div>
            <div>
              <span />
              <span />
            </div>
          </div>
          <span className="catalog-detail-loading__price" />
          <span className="catalog-detail-loading__stock" />
          <div className="catalog-detail-loading__actions">
            <span />
            <span />
          </div>
        </div>
      </div>
    </>
  );
}

export default function ProductDetailPage() {
  const { guitarCode } = useParams();
  const { addToCart, cartStatus, isCartReady } = useCart();
  const { error, product, reload, status } = useCatalogProduct(guitarCode);

  const frame = (content) => (
    <div className="catalog-shell">
      <AppHeader />
      {content}
      <Footer />
    </div>
  );

  if (status === "loading" || status === "idle") {
    return frame(
      <DetailState busy>
        <DetailLoading />
      </DetailState>
    );
  }

  if (status === "not-found") {
    return frame(
      <DetailState tone="catalog-detail__state--not-found">
        <p className="catalog-page__eyebrow">Catálogo</p>
        <h1>Producto no encontrado</h1>
        <p>La guitarra solicitada no existe o ya no está disponible.</p>
        <Link to="/catalog">Volver al catálogo</Link>
      </DetailState>
    );
  }

  if (status === "unavailable" || status === "error") {
    const unavailable = isCatalogUnavailableError(error);
    return frame(
      <DetailState tone="catalog-detail__state--error">
        <InlineAlert variant="request" className="catalog-detail__request-error">
          <h1>{unavailable ? "Catálogo no disponible" : "No se pudo cargar el producto"}</h1>
          <p>
            {unavailable
              ? "El servicio no responde en este momento."
              : "Ocurrió un problema al cargar este producto."}
          </p>
          <button type="button" onClick={reload}>
            Reintentar
          </button>
        </InlineAlert>
      </DetailState>
    );
  }

  const hasStock = product.stockAvailable !== null && product.stockAvailable > 0;
  const hasPrice = Number.isSafeInteger(product.priceClp);
  const canAddToCart = hasStock && hasPrice && isCartReady;

  const handleAddToCart = () => {
    if (canAddToCart) addToCart(getCartLine(product));
  };

  return frame(
    <PageShell as="main" className="catalog-detail" aria-labelledby="product-title">
      <Link className="catalog-detail__back" to="/catalog">
        ← Volver al catálogo
      </Link>
      <ContentGrid className="catalog-detail__layout">
        <GuitarGallery
          key={product.code}
          gallery={product.gallery}
          productBrand={product.brand}
          productName={product.name}
          productCode={product.code}
        />
        <section className="catalog-detail__content">
          <p className="catalog-page__eyebrow">{product.brand}</p>
          <h1 id="product-title">{product.name}</h1>
          <p className="catalog-detail__code">Código: {product.code}</p>
          <p className="catalog-detail__description">
            {product.description || "Consulta la ficha con nuestro equipo para conocer más detalles."}
          </p>

          <dl className="catalog-detail__specs">
            <div>
              <dt>Tipo de madera</dt>
              <dd>{product.woodType ?? "No especificado"}</dd>
            </div>
            <div>
              <dt>Color</dt>
              <dd>{product.color ?? "No especificado"}</dd>
            </div>
            <div>
              <dt>Trastes</dt>
              <dd>{product.fretCount ?? "No especificado"}</dd>
            </div>
          </dl>

          <div className="catalog-detail__price">
            {hasPrice ? <strong>{formatPrice(product.priceClp)}</strong> : <span>Precio no disponible</span>}
          </div>
          <p className="catalog-detail__stock" role="status">
            {hasStock
              ? product.stockAvailable +
                " unidad" +
                (product.stockAvailable === 1 ? "" : "es") +
                " disponible" +
                (product.stockAvailable === 1 ? "" : "s")
              : "Agotada"}
          </p>
          <div className="catalog-detail__actions">
            <button
              type="button"
              className="catalog-detail__action"
              onClick={handleAddToCart}
              disabled={!canAddToCart}
              title={!isCartReady ? "Carrito " + cartStatusLabel(cartStatus) : undefined}
            >
              {canAddToCart ? "Agregar al carrito" : "No disponible"}
            </button>
            <WishlistButton code={product.code} summary={product} />
          </div>
        </section>
      </ContentGrid>
      <PublicReviewsSection
        code={product.code}
        productBrand={product.brand}
        productName={product.name}
      />
    </PageShell>
  );
}
