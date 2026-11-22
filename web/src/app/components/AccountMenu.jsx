import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/useAuth.js";
import InlineAlert from "../../shared/ui/InlineAlert.jsx";
import Menu from "../../shared/ui/Menu.jsx";
import { routes } from "../routes.js";
import styles from "./AppHeader.module.css";

const ACCOUNT_MENU_ID = "account-menu";

const isRouteMatch = (pathname, to) =>
  pathname === to || pathname.startsWith(`${to}/`);

function AccountLink({ children, icon, onClick, to }) {
  const { pathname } = useLocation();
  const isActive = isRouteMatch(pathname, to);

  return (
    <NavLink
      to={to}
      className={styles.accountLink}
      aria-current={isActive ? "page" : undefined}
      role="menuitem"
      onClick={onClick}
    >
      <Icon icon={icon} aria-hidden="true" />
      {children}
    </NavLink>
  );
}

export default function AccountMenu({ compact = false }) {
  const { canAccessAdmin, isSubmitting, logout, operation, status, user } = useAuth();
  const navigate = useNavigate();
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const logoutPendingRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const canOpenMenu = status === "authenticated" && Boolean(user?.id) && !isSubmitting;
  const canLogout = status === "authenticated" && !isSubmitting;
  const accountMenuClassName = compact
    ? `${styles.accountMenu} ${styles.accountMenuCompact}`
    : styles.accountMenu;
  const compactStatusClassName = compact ? ` ${styles.compactAccountLabel}` : "";

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus === true) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!canOpenMenu && isOpen) closeMenu();
  }, [canOpenMenu, closeMenu, isOpen]);

  const handleLogout = async () => {
    if (!canLogout || logoutPendingRef.current) return;
    logoutPendingRef.current = true;
    setLogoutError("");
    try {
      const pendingLogout = logout();
      closeMenu();
      const result = await pendingLogout;
      if (!result?.success) {
        setLogoutError("No fue posible cerrar sesión.");
        return;
      }
      navigate(routes.login);
    } catch {
      setLogoutError("No fue posible cerrar sesión.");
    } finally {
      logoutPendingRef.current = false;
    }
  };

  if (!user) {
    if (status === "checking") {
      return (
        <div className={accountMenuClassName}>
          {compact ? (
            <Icon
              icon="mdi:account-circle"
              className={styles.compactAccountStatusIcon}
              aria-hidden="true"
            />
          ) : null}
          <p
            className={`${styles.accountStatus}${compactStatusClassName}`}
            role="status"
            aria-live="polite"
          >
            Comprobando sesión…
          </p>
        </div>
      );
    }

    if (status !== "anonymous" && status !== "unavailable") {
      return (
        <div className={accountMenuClassName}>
          {compact ? (
            <Icon
              icon="mdi:account-circle"
              className={styles.compactAccountStatusIcon}
              aria-hidden="true"
            />
          ) : null}
          <p
            className={`${styles.accountStatus}${compactStatusClassName}`}
            role="status"
            aria-live="polite"
          >
            Sesión no disponible.
          </p>
        </div>
      );
    }

    return (
      <div className={accountMenuClassName}>
        <Link
          to={routes.login}
          className={compact ? styles.iconButton : styles.accountLink}
        >
          {compact ? <Icon icon="mdi:account-circle" aria-hidden="true" /> : null}
          <span className={compact ? styles.compactAccountLabel : undefined}>
            {status === "unavailable" ? "Reintentar sesión" : "Iniciar sesión"}
          </span>
        </Link>
        {status === "unavailable" ? (
          <p
            className={`${styles.accountStatus}${compactStatusClassName}`}
            role="status"
            aria-live="polite"
          >
            Sesión no disponible.
          </p>
        ) : null}
      </div>
    );
  }

  const statusMessage = isSubmitting
    ? operation === "logout"
      ? "Cerrando sesión…"
      : "Actualizando sesión…"
    : status === "unavailable"
      ? "Sesión temporalmente no disponible."
      : status === "checking"
        ? "Comprobando sesión…"
      : "";

  return (
    <div ref={menuRef} className={accountMenuClassName}>
      <button
        ref={triggerRef}
        type="button"
        id="account-menu-trigger"
        className={`${styles.accountTrigger} ${compact ? styles.accountTriggerCompact : ""}`}
        aria-haspopup="menu"
        aria-expanded={isOpen && canOpenMenu}
        aria-controls={ACCOUNT_MENU_ID}
        aria-disabled={!canOpenMenu}
        aria-busy={isSubmitting}
        aria-label={user.first_name ? `Cuenta de ${user.first_name}` : "Mi cuenta"}
        onClick={() => {
          if (canOpenMenu) setIsOpen((open) => !open);
        }}
      >
        <Icon icon="mdi:account-circle" aria-hidden="true" />
        <span className={`${styles.accountName} ${compact ? styles.compactAccountLabel : ""}`}>
          {user.first_name || "Mi cuenta"}
        </span>
      </button>

      {statusMessage ? (
        <p
          className={`${styles.accountStatus}${compactStatusClassName}`}
          role="status"
          aria-live="polite"
        >
          {statusMessage}
        </p>
      ) : null}
      {logoutError ? (
        <InlineAlert variant="request" className={styles.accountError}>
          {logoutError}
        </InlineAlert>
      ) : null}

      <Menu
        id={ACCOUNT_MENU_ID}
        className={styles.accountMenuPanel}
        labelledBy="account-menu-trigger"
        open={isOpen && canOpenMenu}
        outsideRef={menuRef}
        triggerRef={triggerRef}
        onClose={closeMenu}
        closeOnItemClick={false}
      >
        <div className={styles.accountMenuLabel} role="presentation">
          Cuenta
        </div>
        <AccountLink icon="mdi:account-outline" to={routes.profile.userData} onClick={() => closeMenu()}>
          Mi perfil
        </AccountLink>
        <AccountLink icon="mdi:package-variant-closed" to={routes.profile.orders} onClick={() => closeMenu()}>
          Pedidos
        </AccountLink>
        <AccountLink icon="mdi:heart-outline" to={routes.profile.wishlist} onClick={() => closeMenu()}>
          Favoritos
        </AccountLink>
        {canAccessAdmin ? (
          <AccountLink icon="mdi:cog-outline" to={routes.admin.root} onClick={() => closeMenu()}>
            Administración
          </AccountLink>
        ) : null}
        <button
          type="button"
          className={`${styles.accountLink} ${styles.accountLogout}`}
          role="menuitem"
          disabled={!canLogout}
          aria-busy={isSubmitting}
          onClick={() => void handleLogout()}
        >
          <Icon icon="mdi:logout" aria-hidden="true" />
          {isSubmitting ? "Cerrando sesión…" : "Cerrar sesión"}
        </button>
      </Menu>
    </div>
  );
}
