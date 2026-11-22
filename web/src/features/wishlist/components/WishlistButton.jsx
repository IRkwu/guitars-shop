import { useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { useWishlist } from "../hooks/useWishlist.js";
import { isStableCode } from "../../../shared/api/responseValidation.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";

const getCurrentLocation = (location) => ({
  hash: location.hash,
  pathname: location.pathname,
  search: location.search,
});

const getNotReadyLabel = (status) =>
  status === "loading" ? "Cargando favoritos…" : "Favoritos no disponibles";

export default function WishlistButton({
  className = "",
  code,
  iconOnly = false,
  summary,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { status: authStatus, user, isSubmitting } = useAuth();
  const {
    getMutationError,
    isInWishlist,
    isMutating,
    status,
    toggleWishlist,
  } = useWishlist();
  const isValidCode = isStableCode(code);
  const active = isInWishlist(code);
  const mutating = isMutating(code);
  const isAuthenticationPending = authStatus === "checking" || isSubmitting;
  const isAuthenticatedUser = authStatus === "authenticated" && Boolean(user);
  const isWishlistNotReady = isAuthenticatedUser && status !== "success";
  const disabled =
    !isValidCode || mutating || isAuthenticationPending || isWishlistNotReady;
  const label = active ? "Quitar de favoritos" : "Agregar a favoritos";
  const buttonLabel = mutating
    ? "Actualizando…"
    : isWishlistNotReady
      ? getNotReadyLabel(status)
      : label;
  const buttonClassName = ["wishlist-button", className].filter(Boolean).join(" ");
  const mutationError = getMutationError(code);
  const mutationErrorId = mutationError ? "wishlist-error-" + code : undefined;

  const handleClick = () => {
    if (!isValidCode || mutating || isAuthenticationPending || isWishlistNotReady) {
      return;
    }

    if (authStatus !== "authenticated" || !user) {
      navigate(routes.login, {
        state: { from: getCurrentLocation(location) },
      });
      return;
    }

    void toggleWishlist(code, summary);
  };

  return (
    <div className="wishlist-action">
      <button
        type="button"
        className={buttonClassName}
        onClick={handleClick}
        disabled={disabled}
        aria-pressed={active}
        aria-busy={mutating || isAuthenticationPending || isWishlistNotReady}
        aria-describedby={mutationErrorId}
        aria-label={iconOnly ? buttonLabel + ": " + (summary?.name || code) : undefined}
        title={isWishlistNotReady ? getNotReadyLabel(status) : undefined}
      >
        {iconOnly ? (
          <Icon
            icon={active ? "mdi:heart" : "mdi:heart-outline"}
            width="20"
            height="20"
            aria-hidden="true"
          />
        ) : null}
        <span className={iconOnly ? "sr-only" : undefined}>{buttonLabel}</span>
      </button>
      {mutationError ? (
        <InlineAlert
          id={mutationErrorId}
          variant="request"
          className="wishlist-action__error"
        >
          {mutationError}
        </InlineAlert>
      ) : null}
    </div>
  );
}
