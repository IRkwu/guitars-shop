import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/useAuth.js";
import Dialog from "../../shared/ui/Dialog.jsx";
import InlineAlert from "../../shared/ui/InlineAlert.jsx";
import { routes } from "../routes.js";
import styles from "./AppHeader.module.css";

const DRAWER_TITLE_ID = "mobile-navigation-title";

const isRouteMatch = (pathname, to, end = false, activePrefixes = []) => {
  if (end) return pathname === to;
  return [to, ...activePrefixes].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
};

function MobileRouteLink({ activePrefixes = [], children, end = false, onClick, to }) {
  const { pathname } = useLocation();
  const isActive = isRouteMatch(pathname, to, end, activePrefixes);

  return (
    <NavLink
      to={to}
      end={end}
      className={styles.mobileNavigationLink}
      aria-current={isActive ? "page" : undefined}
      onClick={onClick}
    >
      {children}
    </NavLink>
  );
}

export default function MobileNavigation({
  authStatus,
  canAccessAdmin,
  isOpen,
  onClose,
  primaryNavigation,
  triggerRef,
  user,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState("");
  const [isLogoutInFlight, setIsLogoutInFlight] = useState(false);
  const { isSubmitting, logout, operation } = useAuth();
  const isLogoutPending = isLogoutInFlight || (isSubmitting && operation === "logout");
  const shouldRenderLogoutControl = Boolean(
    isLogoutPending || (user && authStatus === "authenticated"),
  );

  const closeForNavigation = useCallback(() => {
    onClose({ reason: "navigation" });
  }, [onClose]);

  useEffect(() => {
    if (
      !isOpen ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return undefined;
    }

    const mediaQuery = window.matchMedia("(min-width: 48rem)");
    const handleBreakpointChange = (event) => {
      if (!event.matches) return;
      onClose();
    };

    if (mediaQuery.matches) handleBreakpointChange(mediaQuery);

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleBreakpointChange);
      return () => {
        mediaQuery.removeEventListener?.("change", handleBreakpointChange);
      };
    }

    if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(handleBreakpointChange);
      return () => {
        mediaQuery.removeListener?.(handleBreakpointChange);
      };
    }

    return undefined;
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) setLogoutError("");
  }, [isOpen]);

  const handleLogout = async () => {
    if (isSubmitting || isLogoutInFlight) return;
    setLogoutError("");
    setIsLogoutInFlight(true);
    try {
      const result = await logout();
      if (!result?.success) {
        onClose();
        setIsLogoutInFlight(false);
        setLogoutError("No fue posible cerrar sesión.");
        return;
      }

      onClose({ reason: "logout" });
      setIsLogoutInFlight(false);
      navigate(routes.login);
    } catch {
      onClose();
      setIsLogoutInFlight(false);
      setLogoutError("No fue posible cerrar sesión.");
    }
  };

  return (
    <>
      <Dialog
        open={isOpen}
        id="mobile-navigation-drawer"
        title="Menú principal"
        titleId={DRAWER_TITLE_ID}
        className={styles.mobileNavigationDrawer}
        overlayClassName={styles.mobileNavigation}
        placement="start"
        triggerRef={triggerRef}
        routeKey={location.pathname}
        initialFocusSelector="[data-dialog-close='true']"
        onClose={onClose}
        renderHeader={({ close, closeButtonRef, titleId }) => (
          <div className={styles.mobileNavigationHeader}>
            <h2 id={titleId} className={styles.mobileNavigationTitle}>
              Menú principal
            </h2>
            <button
              type="button"
              ref={closeButtonRef}
              className={styles.mobileNavigationClose}
              data-dialog-close="true"
              aria-label="Cerrar menú"
              onClick={close}
            >
              <Icon icon="material-symbols:close" aria-hidden="true" />
            </button>
          </div>
        )}
      >

          <section className={styles.mobileNavigationSection}>
            <p className={styles.mobileNavigationSectionLabel}>Explorar</p>
            <nav aria-label="Navegación principal">
              <ul className={styles.mobileNavigationList}>
                {primaryNavigation.map((item) => (
                  <li key={item.to}>
                    <MobileRouteLink
                      to={item.to}
                      end={item.end}
                      activePrefixes={item.activePrefixes}
                      onClick={closeForNavigation}
                    >
                      {item.label}
                    </MobileRouteLink>
                  </li>
                ))}
              </ul>
            </nav>
          </section>

          <section className={styles.mobileNavigationSection}>
            <p className={styles.mobileNavigationSectionLabel}>Cuenta</p>
            {user && authStatus === "authenticated" ? (
              <p className={styles.mobileNavigationUser}>
                Sesión de {user.first_name || "cliente"}
              </p>
            ) : null}
            <ul className={styles.mobileNavigationList}>
              {user && authStatus === "authenticated" ? (
                <>
                  <li key="profile">
                    <MobileRouteLink to={routes.profile.userData} onClick={closeForNavigation}>
                      Mi perfil
                    </MobileRouteLink>
                  </li>
                  <li key="orders">
                    <MobileRouteLink to={routes.profile.orders} onClick={closeForNavigation}>
                      Pedidos
                    </MobileRouteLink>
                  </li>
                  <li key="wishlist">
                    <MobileRouteLink to={routes.profile.wishlist} onClick={closeForNavigation}>
                      Favoritos
                    </MobileRouteLink>
                  </li>
                  {canAccessAdmin ? (
                    <li key="admin">
                      <MobileRouteLink to={routes.admin.root} onClick={closeForNavigation}>
                        Administración
                      </MobileRouteLink>
                    </li>
                  ) : null}
                </>
              ) : null}
              {shouldRenderLogoutControl ? (
                <li key="logout">
                  <button
                    type="button"
                    className={styles.mobileNavigationLogout}
                    disabled={isSubmitting || isLogoutInFlight}
                    aria-busy={isSubmitting || isLogoutInFlight}
                    onClick={() => void handleLogout()}
                  >
                    {isLogoutPending ? "Cerrando sesión…" : "Cerrar sesión"}
                  </button>
                </li>
              ) : authStatus === "checking" ? (
                <li>
                  <p className={styles.mobileNavigationStatus} role="status" aria-live="polite">
                    Comprobando sesión…
                  </p>
                </li>
              ) : authStatus === "unavailable" ? (
                <li>
                  <MobileRouteLink to={routes.login} onClick={closeForNavigation}>
                    Reintentar sesión
                  </MobileRouteLink>
                </li>
              ) : authStatus === "anonymous" ? (
                <li>
                  <MobileRouteLink to={routes.login} onClick={closeForNavigation}>
                    Iniciar sesión
                  </MobileRouteLink>
                </li>
              ) : (
                <li>
                  <p className={styles.mobileNavigationStatus} role="status" aria-live="polite">
                    Sesión no disponible.
                  </p>
                </li>
              )}
            </ul>
            {authStatus === "unavailable" ? (
              <p className={styles.mobileNavigationStatus} role="status" aria-live="polite">
                La sesión no está disponible temporalmente.
              </p>
            ) : null}
          </section>
      </Dialog>
      {logoutError ? (
        <InlineAlert variant="request" className={styles.mobileNavigationError}>
          {logoutError}
        </InlineAlert>
      ) : null}
    </>
  );
}
