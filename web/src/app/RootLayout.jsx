import { useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useCart } from "../features/cart/hooks/useCart.js";
import CartModal from "../components/CartModal.jsx";
import { routes } from "./routes.js";

export default function RootLayout() {
  const location = useLocation();
  const { cartFeedback, isCartReady, setIsCartOpen } = useCart();

  useLayoutEffect(() => {
    setIsCartOpen(location.pathname === routes.cart && isCartReady);
  }, [isCartReady, location.pathname, setIsCartOpen]);

  return (
    <>
      <a className="skip-link" href="#main-content">
        Saltar al contenido principal
      </a>
      <div className="cart-live-region" role="status" aria-live="polite" aria-atomic="true">
        {cartFeedback?.message ?? ""}
      </div>
      <Outlet />
      <CartModal />
    </>
  );
}
