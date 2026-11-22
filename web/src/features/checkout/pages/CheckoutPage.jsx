import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import Footer from "../../../components/Footer.jsx";
import { routeBuilders, routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import { formatPrice } from "../../../utils/common.js";
import OrderReview from "../components/OrderReview.jsx";
import ShippingAddressForm from "../components/ShippingAddressForm.jsx";
import { useCheckout } from "../hooks/useCheckout.js";
import "../styles/checkout.css";

const CHECKOUT_FIELDS = Object.freeze({
  street_name: ["checkout-address-street_name", "calle y número"],
  commune: ["checkout-address-commune", "comuna"],
  region: ["checkout-address-region", "región"],
  address_type: ["checkout-address-address_type", "tipo de dirección"],
  directions: ["checkout-address-directions", "indicaciones"],
  address_id: ["checkout-address-id", "dirección guardada"],
  items: ["checkout-items-title", "productos"],
});

export default function CheckoutPage() {
  const headingRef = useRef(null);
  const navigate = useNavigate();
  const { status: authStatus, user } = useAuth();
  const checkout = useCheckout();
  const {
    addresses,
    addressError,
    addressMode,
    addressStatus,
    canCheckout,
    checkoutError,
    checkoutStatus,
    conflictDetails,
    fieldErrors,
    fieldErrorRevision,
    getCatalogItem,
    handleInlineAddressChange,
    handleModeChange,
    handleReconcileConflict,
    handleRemoveItem,
    handleRetry,
    handleSelectedAddressChange,
    handleSubmit,
    inlineAddress,
    isReconciling,
    isSubmitting,
    loadAddresses,
    pricing,
    selectedAddressId,
    cartItems,
  } = checkout;

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (checkoutStatus !== "success" || !checkout.order) return;
    navigate(routeBuilders.orderConfirmation(checkout.order.orderId), {
      replace: true,
    });
  }, [checkout.order, checkoutStatus, navigate]);


  const isBlocked = !canCheckout || cartItems.length === 0;
  const accountName = [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  const addressFieldId = addressMode === "inline"
    ? "checkout-address-street_name"
    : addresses.length > 0 ? "checkout-address-id" : "shipping-address-title";
  const addressField = [addressFieldId, "dirección de envío"];
  const fieldTargets = {
    ...CHECKOUT_FIELDS,
    shippingAddress: addressField,
    shipping_address: addressField,
  };
  const fieldIssues = Object.entries(fieldTargets).flatMap(([field, [targetId, label]]) => {
    const message = fieldErrors[field];
    if (!message) return [];
    const useAddressTarget = field !== "items" && (addressMode === "saved" || field === "address_id");
    const target = useAddressTarget ? addressFieldId : targetId;
    return [{ field, targetId: target, label, message }];
  });
  const showCheckoutError = checkoutError && (
    checkoutStatus !== "error" ||
    cartItems.length === 0 ||
    fieldIssues.length === 0 ||
    Object.keys(fieldErrors).some((field) => !Object.hasOwn(fieldTargets, field))
  );
  const showKnownSubtotal = pricing.hasPendingPrices && pricing.pricedLineCount > 0 &&
    Number.isSafeInteger(pricing.knownSubtotalClp);
  const subtotal = showKnownSubtotal
    ? pricing.knownSubtotalClp
    : pricing.hasPendingPrices ? null : pricing.estimatedSubtotalClp;
  const submitHelp = isSubmitting
    ? "Estamos verificando y enviando el pedido."
    : cartItems.length === 0
      ? "Agrega productos al carrito antes de crear el pedido."
      : addressStatus === "loading"
        ? "Espera mientras cargamos tus direcciones."
        : authStatus !== "authenticated"
          ? "Inicia sesión para crear un pedido."
          : !canCheckout
            ? "El carrito debe estar sincronizado y disponible antes de crear el pedido."
            : null;

  return (
    <div className="checkout-page">
      <AppHeader />
      <main
        id="main-content"
        tabIndex={-1}
        className="checkout-page__main"
        aria-labelledby="checkout-page-title"
        aria-busy={isSubmitting || isReconciling || addressStatus === "loading"}
      >
        <div className="checkout-page__intro">
          <p className="checkout-eyebrow">Compra segura</p>
          <h1 id="checkout-page-title" ref={headingRef} tabIndex={-1}>
            Confirmar pedido
          </h1>
          {authStatus === "authenticated" && cartItems.length > 0 ? (
            <div className="checkout-account">
              <span>Pedido para <strong>{accountName || "tu cuenta"}</strong></span>
              <Link to={routes.profile.userData} className="checkout-account__link">
                Revisar datos de mi cuenta
              </Link>
            </div>
          ) : null}
        </div>

        {showCheckoutError ? (
          <InlineAlert variant="request" className="checkout-alert">
            <p>{checkoutError}</p>
            {conflictDetails.length > 0 ? (
              <ul>
                {conflictDetails.map((detail, index) => (
                  <li key={detail + index}>{detail}</li>
                ))}
              </ul>
            ) : null}
            {checkoutStatus === "unknown" ? (
              <div className="checkout-alert__actions">
                <button type="button" onClick={handleRetry} disabled={isSubmitting}>
                  Reintentar con la misma clave
                </button>
                <button type="button" className="button-secondary" onClick={checkout.cancelAttempt}>
                  Cancelar intento
                </button>
              </div>
            ) : null}
            {checkoutStatus === "conflict" ? (
              <div className="checkout-alert__actions">
                <button type="button" onClick={handleReconcileConflict} disabled={isReconciling}>
                  Actualizar carrito
                </button>
                <button type="button" className="button-secondary" onClick={checkout.cancelAttempt}>
                  Comenzar nuevo intento
                </button>
              </div>
            ) : null}
          </InlineAlert>
        ) : null}

        {checkoutStatus === "checking" ? (
          <p className="checkout-status" role="status" aria-live="polite">
            Verificando disponibilidad del carrito…
          </p>
        ) : null}
        {checkoutStatus === "submitting" ? (
          <p className="checkout-status" role="status" aria-live="polite">
            Enviando el pedido al servidor…
          </p>
        ) : null}

        {cartItems.length === 0 ? (
          <div className="checkout-empty checkout-card">
            <h2>Tu carrito está vacío</h2>
            <p>Agrega una guitarra antes de continuar con el pedido.</p>
            <Link to={routes.catalog} className="checkout-primary-link">
              Explorar catálogo
            </Link>
          </div>
        ) : (
          <form className="checkout-layout" onSubmit={handleSubmit} noValidate>
            <div className="checkout-layout__main">
              <ShippingAddressForm
                addresses={addresses}
                addressStatus={addressStatus}
                addressError={addressError}
                mode={addressMode}
                selectedAddressId={selectedAddressId}
                inlineAddress={inlineAddress}
                fieldIssues={fieldIssues}
                fieldErrorRevision={fieldErrorRevision}
                onModeChange={handleModeChange}
                onSelectedAddressChange={handleSelectedAddressChange}
                onInlineChange={handleInlineAddressChange}
                onRetry={loadAddresses}
                disabled={isSubmitting}
              />

              <OrderReview
                items={cartItems}
                getCatalogItem={getCatalogItem}
                onRemove={handleRemoveItem}
                disabled={isSubmitting}
              />
            </div>

            <aside className="checkout-summary checkout-card" aria-labelledby="checkout-summary-title">
              <p className="checkout-eyebrow">Resumen</p>
              <h2 id="checkout-summary-title">Total del pedido</h2>
              <dl className="checkout-summary__costs">
                <div className="checkout-summary__line">
                  <dt>{showKnownSubtotal ? "Subtotal conocido" : "Subtotal"}</dt>
                  <dd>{Number.isSafeInteger(subtotal) ? formatPrice(subtotal) : "Por verificar"}</dd>
                </div>
                <div className="checkout-summary__line">
                  <dt>Envío</dt>
                  <dd>Por confirmar</dd>
                </div>
                <div className="checkout-summary__line checkout-summary__line--total">
                  <dt>Total</dt>
                  <dd>Por confirmar</dd>
                </div>
              </dl>
              <button
                type="submit"
                className="checkout-primary-button"
                disabled={isBlocked || isSubmitting || addressStatus === "loading"}
                aria-busy={isSubmitting}
                aria-describedby="checkout-submit-help"
              >
                {isSubmitting ? "Procesando…" : "Crear pedido"}
              </button>
              <p className="checkout-summary__note" id="checkout-submit-help">
                {submitHelp ?? "El pedido queda pendiente de pago."}
              </p>
            </aside>
          </form>
        )}
      </main>
      <Footer />
    </div>
  );
}
