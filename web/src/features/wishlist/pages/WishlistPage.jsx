import { useState } from "react";
import { Link } from "react-router-dom";
import { routeBuilders } from "../../../app/routes.js";
import { useCatalogProduct } from "../../catalog/hooks/useCatalog.js";
import { formatAvailableStock, formatPrice } from "../../../utils/common.js";
import WishlistButton from "../components/WishlistButton.jsx";
import { useWishlist } from "../hooks/useWishlist.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import brandStyles from "../../../shared/ui/ProductBrand.module.css";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import "../styles/wishlist.css";

const PAGE_SIZE = 12;

function WishlistLoading() {
  return (
    <section className="wishlist-state wishlist-state--loading" aria-busy="true" aria-live="polite">
      <p role="status">Cargando tus favoritos…</p>
      <div className="wishlist-page__list wishlist-page__list--loading" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <article className="wishlist-skeleton" key={index}>
            <div className="wishlist-skeleton__media" />
            <div className="wishlist-skeleton__content">
              <span className="wishlist-skeleton__eyebrow" />
              <span className="wishlist-skeleton__name" />
              <span className="wishlist-skeleton__price" />
              <span className="wishlist-skeleton__availability" />
              <div className="wishlist-skeleton__actions">
                <span />
                <span />
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function WishlistError({ error, onRetry }) {
  const message = presentError(
    error,
    "Ocurrió un problema al consultar tu lista.",
    "wishlist",
  );

  return (
    <InlineAlert variant="request" className="wishlist-state wishlist-state--error">
      <h1>No se pudieron cargar tus favoritos</h1>
      <p>{message}</p>
      <button type="button" onClick={() => void onRetry()}>
        Reintentar
      </button>
    </InlineAlert>
  );
}

function WishlistEmpty() {
  return (
    <section className="wishlist-state" aria-live="polite">
      <h2>Aún no tienes favoritos</h2>
      <p>Guarda las guitarras que quieras comparar más tarde.</p>
      <Link className="wishlist-state__link" to="/catalog">
        Explorar catálogo
      </Link>
    </section>
  );
}

function WishlistCard({ item }) {
  const { product: catalogProduct } = useCatalogProduct(
    item.brand ? "" : item.code,
  );
  const brand = item.brand || catalogProduct?.brand;
  const title = item.model || catalogProduct?.model || item.displayName;

  return (
    <article className="wishlist-card">
      <Link
        className="wishlist-card__media"
        to={routeBuilders.guitarDetail(item.code)}
        aria-label={`Ver ${title}`}
      >
        {item.imageUrl ? (
          <img src={item.imageUrl} alt="" loading="lazy" />
        ) : (
          <span aria-hidden="true">Sin imagen</span>
        )}
      </Link>

      <div className="wishlist-card__content">
        {brand ? <p className={brandStyles.label}>{brand}</p> : null}
        <h2>
          <Link to={routeBuilders.guitarDetail(item.code)}>{title}</Link>
        </h2>
        <p className="wishlist-card__price">
          {Number.isSafeInteger(item.salePriceClp)
            ? formatPrice(item.salePriceClp)
            : "Precio no disponible"}
        </p>
        <p className="wishlist-card__availability" role="status">
          {item.available && item.stock > 0
            ? formatAvailableStock(item.stock)
            : "No disponible actualmente"}
        </p>
        <div className="wishlist-card__actions">
          <Link
            className="wishlist-card__link"
            to={routeBuilders.guitarDetail(item.code)}
          >
            Ver detalles
          </Link>
          <WishlistButton code={item.code} summary={item} />
        </div>
      </div>
    </article>
  );
}

export default function WishlistPage() {
  const { error, items, reload, status } = useWishlist();
  const [requestedPage, setRequestedPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const offset = (page - 1) * PAGE_SIZE;

  if (status === "loading" || status === "inactive") {
    return (
      <div className="wishlist-page">
        <header className="wishlist-page__heading">
          <p className="wishlist-page__eyebrow">Mi cuenta</p>
          <h1>Mis favoritos</h1>
        </header>
        {status === "inactive" ? (
          <section className="wishlist-state" aria-live="polite">
            <p>Comprobando tu sesión…</p>
          </section>
        ) : (
          <WishlistLoading />
        )}
      </div>
    );
  }

  return (
    <div className="wishlist-page">
      <header className="wishlist-page__heading">
        <p className="wishlist-page__eyebrow">Mi cuenta</p>
        <h1>Mis favoritos</h1>
        <p>Consulta tus guitarras guardadas y vuelve a sus fichas cuando quieras.</p>
      </header>

      {status === "error" ? <WishlistError error={error} onRetry={reload} /> : null}
      {status === "success" && items.length === 0 ? <WishlistEmpty /> : null}

      {status === "success" && items.length > 0 ? (
        <>
          <div className="wishlist-page__list">
            {items.slice(offset, offset + PAGE_SIZE).map((item) => (
              <WishlistCard key={item.code} item={item} />
            ))}
          </div>
          <PaginationControls
            page={page}
            pageCount={pageCount}
            total={items.length}
            label="Páginas de favoritos"
            onPrevious={() => setRequestedPage(page - 1)}
            onNext={() => setRequestedPage(page + 1)}
          />
        </>
      ) : null}
    </div>
  );
}
