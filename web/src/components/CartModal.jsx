import { useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../app/routes.js";
import { useCart } from "../features/cart/hooks/useCart.js";
import CartDrawerView from "./CartDrawerView.jsx";

export default function CartModal() {
  const {
    cartItems,
    cartStatus,
    checkoutBlockedReason,
    canCheckout,
    getCatalogItem,
    isCartOpen,
    isCartReady,
    isReconciling,
    isRefreshingAvailability,
    itemCount,
    pricing,
    refreshAvailability,
    removeFromCart,
    setIsCartOpen,
    updateQuantity,
  } = useCart();
  const location = useLocation();
  const navigate = useNavigate();

  const cartCloseButtonRef = useRef(null);

  const handleRemoveLine = useCallback(
    (line) => {
      const soleLine =
        cartItems.length === 1 &&
        cartItems[0].itemType === line.itemType &&
        cartItems[0].itemCode === line.itemCode;

      if (isCartOpen && soleLine && cartCloseButtonRef.current?.isConnected) {
        cartCloseButtonRef.current.focus({ preventScroll: true });
      }

      removeFromCart(line);
    },
    [cartItems, isCartOpen, removeFromCart],
  );

  const closeCart = useCallback(() => {
    if (location.pathname === routes.cart) {
      navigate(routes.catalog, {
        state: { restoreCartTriggerFocus: true },
      });
      setIsCartOpen(false);
      return;
    }
    setIsCartOpen(false);
  }, [location.pathname, navigate, setIsCartOpen]);

  const handleCheckout = () => {
    if (checkoutBlockedReason === "authentication_required") {
      navigate(routes.checkout);
      setIsCartOpen(false);
      return;
    }
    if (!canCheckout) return;
    navigate(routes.checkout);
    setIsCartOpen(false);
  };

  return (
    <CartDrawerView cartItems={cartItems} cartStatus={cartStatus}
      checkoutBlockedReason={checkoutBlockedReason} canCheckout={canCheckout}
      getCatalogItem={getCatalogItem} isCartOpen={isCartOpen} isCartReady={isCartReady}
      isReconciling={isReconciling} isRefreshingAvailability={isRefreshingAvailability}
      itemCount={itemCount} pricing={pricing} refreshAvailability={refreshAvailability}
      updateQuantity={updateQuantity} onRemove={handleRemoveLine}
      onClose={closeCart} onCheckout={handleCheckout}
      closeButtonRef={cartCloseButtonRef} routeKey={location.pathname} />
  );
}
