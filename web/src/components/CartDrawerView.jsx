import { Link } from "react-router-dom";
import { routes } from "../app/routes.js";
import CartLine from "../features/cart/components/CartLine.jsx";
import CartPriceSummary from "../features/cart/components/CartPriceSummary.jsx";
import Dialog from "../shared/ui/Dialog.jsx";
import NotificationDock from "../shared/ui/NotificationDock.jsx";
import useCartDrawerLayout from "./useCartDrawerLayout.js";
import "../styles/CartModal.css";

const blockedMessage = {
  empty: "Tu carrito está vacío.",
  reconcile_error: "No se pudo verificar el catálogo.",
  reconciling: "Verificando disponibilidad…",
  unavailable_lines: "Hay líneas que no están disponibles.",
};

export default function CartDrawerView({
  cartItems, cartStatus, checkoutBlockedReason, canCheckout, getCatalogItem,
  isCartOpen, isCartReady, isReconciling, isRefreshingAvailability, itemCount, pricing, refreshAvailability,
  updateQuantity, onRemove, onClose, onCheckout, closeButtonRef, routeKey,
}) {
  useCartDrawerLayout(isCartOpen, cartItems.length > 0);
  return (
    <Dialog open={isCartOpen} id="cart-dialog" closeButtonRef={closeButtonRef}
      title={`Tu carrito (${itemCount} ${itemCount === 1 ? "producto" : "productos"})`}
      titleId="cart-dialog-title" className="cart-modal" overlayClassName="cart-modal-overlay"
      placement="end" triggerId="cart-trigger" routeKey={routeKey}
      initialFocusSelector="[data-dialog-close='true']" onClose={onClose}
      aria-busy={isReconciling}
      renderHeader={({ close, closeButtonRef: assignClose, titleId }) => (
        <div className="cart-header" data-cart-fixed="true">
          <div>
            <h2 id={titleId}>Tu carrito</h2>
            <p className="cart-count">{itemCount} {itemCount === 1 ? "producto" : "productos"}</p>
          </div>
          <button type="button" ref={assignClose} className="close-button"
            data-dialog-close="true" onClick={close} aria-label="Cerrar carrito">×</button>
        </div>
      )}>
      <NotificationDock fallbackFocusRef={closeButtonRef} />
      <div className="cart-items">
        {!isCartReady ? (
          <div className="empty-cart-message"><p role="status">El carrito se está preparando para la sesión actual.</p></div>
        ) : cartItems.length === 0 ? (
          <div className="empty-cart-message">
            <p>Tu carrito está vacío.</p>
            <Link className="cart-catalog-link" to={routes.catalog}
              state={{ restoreCartTriggerFocus: true }}
              onClick={(event) => {
                const isPlainPrimaryClick =
                  event.button === 0 &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey;
                if (!isPlainPrimaryClick) return;
                if (routeKey === routes.cart) event.preventDefault();
                onClose();
              }}>Explorar catálogo</Link>
          </div>
        ) : cartItems.map((line) => (
          <CartLine key={line.itemType + ":" + line.itemCode} compact line={line}
            catalogItem={getCatalogItem(line)} onRemove={onRemove} onSetQuantity={updateQuantity} />
        ))}
      </div>
      {cartItems.length > 0 ? (
        <div className="cart-footer" data-cart-fixed="true">
          <div className="cart-summary">
            <CartPriceSummary pricing={pricing} rowClassName="cart-total" />
            {checkoutBlockedReason && checkoutBlockedReason !== "authentication_required" ? (
              <p role="status">{blockedMessage[checkoutBlockedReason] ?? "Actualiza la disponibilidad antes de comprar."}</p>
            ) : null}
          </div>
          {isRefreshingAvailability || checkoutBlockedReason === "reconcile_error" || checkoutBlockedReason === "unavailable_lines" ? (
            <button type="button" className="cart-reconcile-button"
              onClick={() => void refreshAvailability()} disabled={isReconciling || isRefreshingAvailability}>
              {isRefreshingAvailability ? "Actualizando…" : "Actualizar disponibilidad"}
            </button>
          ) : null}
          <div className="cart-footer-actions">
            <button type="button" className="cart-continue-button" onClick={onClose}>Seguir explorando</button>
            <button type="button" className="confirm-button" onClick={onCheckout}
              disabled={!canCheckout && checkoutBlockedReason !== "authentication_required"}>
              {checkoutBlockedReason === "authentication_required" ? "Inicia sesión para comprar"
                : canCheckout ? "Continuar al pago" : cartStatus === "reconciling" ? "Verificando…" : "Pago no disponible"}
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
