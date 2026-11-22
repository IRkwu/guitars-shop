import { Link } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import Footer from "../../../components/Footer.jsx";
import { routes } from "../../../app/routes.js";
import CartLine from "../components/CartLine.jsx";
import CartPriceSummary from "../components/CartPriceSummary.jsx";
import { useCart } from "../hooks/useCart.js";
import PageShell from "../../../shared/ui/layout/PageShell.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import "../../../styles/CartModal.css";

const blockedMessage = {
  authentication_required: "Inicia sesión para continuar con la compra.",
  empty: "Tu carrito está vacío.",
  reconcile_error: "No se pudo verificar el catálogo. Inténtalo nuevamente.",
  reconciling: "Verificando disponibilidad…",
  unavailable_lines: "Corrige las líneas no disponibles antes de continuar.",
};

function CartLoadingState() {
  return (
    <section className="cart-page__state cart-page__state--loading" aria-live="polite" aria-busy="true">
      <p role="status">Preparando el carrito para la sesión actual…</p>
      <div className="cart-page__loading-line" aria-hidden="true">
        <div className="cart-page__loading-media" />
        <div className="cart-page__loading-details">
          <span className="cart-page__loading-label" />
          <span className="cart-page__loading-title" />
          <div className="cart-page__loading-meta">
            <span />
            <span />
          </div>
          <div className="cart-page__loading-availability">
            <span />
            <span />
          </div>
          <div className="cart-page__loading-controls">
            <span />
          </div>
        </div>
        <div className="cart-page__loading-actions">
          <span />
        </div>
      </div>
    </section>
  );
}

export default function CartPage() {
  const {
    cartItems,
    cartStatus,
    checkoutBlockedReason,
    canCheckout,
    getCatalogItem,
    isCartReady,
    isReconciling,
    isRefreshingAvailability,
    pricing,
    refreshAvailability,
    removeFromCart,
    updateQuantity,
  } = useCart();

  const handleReconcile = () => {
    void refreshAvailability();
  };

  return (
    <div className="cart-page">
      <AppHeader />
      <PageShell
        as="main"
        className="cart-page__content"
        aria-labelledby="cart-page-title"
        aria-busy={!isCartReady || isReconciling}
      >
        <header className="cart-page__heading">
          <p className="catalog-page__eyebrow">Carrito</p>
          <h1 id="cart-page-title">Tu carrito</h1>
          <p>Revisa tus instrumentos y confirma la disponibilidad antes de comprar.</p>
        </header>

        {!isCartReady ? (
          <CartLoadingState />
        ) : cartItems.length === 0 ? (
          <section className="cart-page__state cart-page__state--empty" aria-live="polite">
            <h2>Tu carrito está vacío</h2>
            <p role="status">Agrega una guitarra para comenzar tu selección.</p>
            <Link className="cart-page__catalog-link" to={routes.catalog}>
              Explorar catálogo
            </Link>
          </section>
        ) : (
          <>
            {isReconciling ? (
              <p className="cart-page__status" role="status">
                Verificando disponibilidad…
              </p>
            ) : null}
            {cartStatus === "error" ? (
            <InlineAlert variant="request" className="cart-page__alert">
                <p>No se pudo actualizar la disponibilidad.</p>
                <button type="button" onClick={handleReconcile}>
                  Reintentar
                </button>
              </InlineAlert>
            ) : null}
            <div className="cart-items cart-page__items">
              {cartItems.map((line) => (
                <CartLine
                  key={line.itemType + ":" + line.itemCode}
                  line={line}
                  catalogItem={getCatalogItem(line)}
                  onRemove={removeFromCart}
                  onSetQuantity={updateQuantity}
                />
              ))}
            </div>
            <section className="cart-page__summary" aria-labelledby="cart-summary-title">
              <h2 id="cart-summary-title">Resumen</h2>
              <CartPriceSummary pricing={pricing} as="p" />
              {canCheckout ? (
                <Link className="cart-page__checkout" to={routes.checkout}>
                  Continuar al pago
                </Link>
              ) : checkoutBlockedReason === "authentication_required" ? (
                <Link className="cart-page__checkout" to={routes.checkout}>
                  Inicia sesión para comprar
                </Link>
              ) : (
                <>
                  <p role="status">
                    {blockedMessage[checkoutBlockedReason] ??
                      "El pago estará disponible cuando el carrito esté listo."}
                  </p>
                  {isRefreshingAvailability || checkoutBlockedReason === "reconcile_error" ||
                  checkoutBlockedReason === "unavailable_lines" ? (
                    <button
                      type="button"
                      className="cart-reconcile-button"
                      onClick={handleReconcile}
                      disabled={isReconciling || isRefreshingAvailability}
                    >
                      {isRefreshingAvailability ? "Actualizando…" : "Actualizar disponibilidad"}
                    </button>
                  ) : null}
                </>
              )}
            </section>
          </>
        )}
      </PageShell>
      <Footer />
    </div>
  );
}
