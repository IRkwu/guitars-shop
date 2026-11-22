import { formatPrice } from "../../../utils/common.js";
import styles from "./CustomizerActionBar.module.css";

export default function CustomizerActionBar({
  estimatedPriceClp,
  serverTotalPriceClp,
  authStatus,
  isPurchasing,
  canPurchase,
  onPurchase,
  onRequireLogin,
}) {
  const hasServerTotal =
    Number.isSafeInteger(serverTotalPriceClp) && serverTotalPriceClp >= 0;
  const displayedPriceClp = hasServerTotal
    ? serverTotalPriceClp
    : estimatedPriceClp;
  const hasDisplayedPrice =
    Number.isSafeInteger(displayedPriceClp) && displayedPriceClp >= 0;

  return (
    <div
      className={styles.actionBar}
      role="region"
      aria-label="Acciones de configuración"
    >
      <div className={styles.total}>
        <span>
          {hasServerTotal
            ? "Total confirmado por el servidor"
            : "Precio estimado actual"}
        </span>
        <strong>
          {hasDisplayedPrice
            ? formatPrice(displayedPriceClp)
            : "Precio pendiente de verificación"}
        </strong>
      </div>

      {authStatus === "checking" ? (
        <p className={styles.muted} role="status">Verificando tu sesión…</p>
      ) : authStatus === "authenticated" ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={!canPurchase || isPurchasing}
            aria-busy={isPurchasing}
            onClick={() => void onPurchase()}
          >
            {isPurchasing ? "Guardando y añadiendo…" : "Añadir al carrito"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.primaryButton}
          onClick={onRequireLogin}
        >
          Inicia sesión para guardar o comprar
        </button>
      )}
    </div>
  );
}
