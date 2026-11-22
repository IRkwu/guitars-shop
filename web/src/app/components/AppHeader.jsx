import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/useAuth.js";
import { useCart } from "../../features/cart/hooks/useCart.js";
import { cartStatusLabel } from "../../features/cart/model/cartPresentation.js";
import { routes } from "../routes.js";
import AccountMenu from "./AccountMenu.jsx";
import MobileNavigation from "./MobileNavigation.jsx";
import styles from "./AppHeader.module.css";

const PRIMARY_NAVIGATION = Object.freeze([
  { label: "Inicio", to: routes.home, end: true },
  {
    label: "Catálogo",
    to: routes.catalog,
    activePrefixes: ["/guitars"],
  },
  { label: "Personaliza", to: routes.customizer },
]);

const MOBILE_MENU_ID = "mobile-navigation-drawer";

const isRouteMatch = (pathname, to, end = false, activePrefixes = []) => {
  if (end) return pathname === to;
  return [to, ...activePrefixes].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
};

function RouteLink({
  activePrefixes = [],
  children,
  className,
  end = false,
  to,
}) {
  const { pathname } = useLocation();
  const isActive = isRouteMatch(pathname, to, end, activePrefixes);

  return (
    <Link
      to={to}
      className={className}
      aria-current={isActive ? "page" : undefined}
    >
      {children}
    </Link>
  );
}

export default function AppHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const menuTriggerRef = useRef(null);
  const cartTriggerRef = useRef(null);
  const consumedFocusLocationKeyRef = useRef(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { canAccessAdmin, status, user } = useAuth();
  const {
    cartStatus,
    isCartOpen,
    isCartReady,
    itemCount,
    setIsCartOpen,
  } = useCart();

  useLayoutEffect(() => {
    if (
      location.pathname !== routes.catalog ||
      location.state?.restoreCartTriggerFocus !== true ||
      isCartOpen ||
      !isCartReady ||
      consumedFocusLocationKeyRef.current === location.key
    ) {
      return;
    }

    const trigger = cartTriggerRef.current;
    if (!trigger?.isConnected || trigger.disabled) return;

    const active = document.activeElement;
    const dialog = document.getElementById("cart-dialog");
    const canRestoreFocus =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      active === trigger ||
      active?.id === "cart-trigger" ||
      dialog?.contains(active);

    if (canRestoreFocus) {
      trigger.focus({ preventScroll: true });
      if (document.activeElement !== trigger) return;
    }

    consumedFocusLocationKeyRef.current = location.key;
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      { replace: true, state: null, preventScrollReset: true },
    );
  }, [
    isCartOpen,
    isCartReady,
    location.hash,
    location.key,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);

  const closeMobileNavigation = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  const handleCartClick = () => {
    if (!isCartReady) return;
    setIsCartOpen(true);
  };

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link to={routes.home} className={styles.brand} aria-label="Guitarras, inicio">
          Guitarras
        </Link>

        <nav className={styles.primary} aria-label="Navegación principal">
          <ul className={styles.primaryList}>
            {PRIMARY_NAVIGATION.map((item) => (
              <li key={item.to}>
                <RouteLink
                  to={item.to}
                  end={item.end}
                  activePrefixes={item.activePrefixes}
                  className={`${styles.navLink} ${
                    item.to === routes.customizer ? styles.personalizeLink : ""
                  }`}
                >
                  {item.to === routes.customizer ? (
                    <>
                      <span>{item.label}</span>
                      <Icon
                        icon="mdi:arrow-top-right"
                        width="20"
                        height="20"
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    item.label
                  )}
                </RouteLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.actions}>
          <button
            ref={cartTriggerRef}
            type="button"
            id="cart-trigger"
            className={styles.iconButton}
            onClick={handleCartClick}
            disabled={!isCartReady}
            aria-haspopup="dialog"
            aria-controls="cart-dialog"
            aria-expanded={isCartOpen}
            aria-label={`Abrir carrito, ${itemCount} ${itemCount === 1 ? "producto" : "productos"}`}
            title={!isCartReady ? `Carrito ${cartStatusLabel(cartStatus)}` : undefined}
          >
            <Icon icon="mynaui:cart-solid" aria-hidden="true" />
            <span className={styles.cartCount} aria-hidden="true">
              {itemCount}
            </span>
          </button>

          <AccountMenu compact />

          <button
            ref={menuTriggerRef}
            type="button"
            className={styles.menuTrigger}
            aria-haspopup="dialog"
            aria-expanded={isMenuOpen}
            aria-controls={MOBILE_MENU_ID}
            aria-label={isMenuOpen ? "Cerrar menú" : "Abrir menú"}
            onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
          >
            <Icon
              icon={isMenuOpen ? "material-symbols:close" : "material-symbols:menu"}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <MobileNavigation
        isOpen={isMenuOpen}
        onClose={closeMobileNavigation}
        triggerRef={menuTriggerRef}
        primaryNavigation={PRIMARY_NAVIGATION}
        user={user}
        authStatus={status}
        canAccessAdmin={canAccessAdmin}
      />
    </header>
  );
}
