import { formatPrice } from "../../../utils/common.js";
import styles from "./CustomizerPriceBadge.module.css";

const isSafeEstimate = (value) =>
  Number.isSafeInteger(value) && value >= 0;

export default function CustomizerPriceBadge({
  compact = false,
  estimatedPriceClp,
  serverTotalPriceClp,
}) {
  const hasEstimate = isSafeEstimate(estimatedPriceClp);
  const hasServerTotal = isSafeEstimate(serverTotalPriceClp);
  const displayedPriceClp = hasServerTotal
    ? serverTotalPriceClp
    : estimatedPriceClp;
  const hasDisplayedPrice = hasServerTotal || hasEstimate;
  const label = hasServerTotal
    ? (compact ? "Total confirmado" : "Total confirmado por el servidor")
    : (compact ? "Estimado" : "Estimación local");

  return (
    <aside
      className={compact ? styles.compact : styles.badge}
      aria-label={
        hasServerTotal
          ? "Total confirmado por el servidor"
          : "Precio estimado de la configuración"
      }
    >
      <span className={styles.label}>{label}</span>
      <strong className={styles.value}>
        {hasDisplayedPrice ? formatPrice(displayedPriceClp) : "Pendiente"}
      </strong>
      {compact ? null : (
        <span className={styles.note}>
          {hasServerTotal
            ? "Total devuelto por el servidor para este borrador."
            : hasEstimate
              ? "Monto estimado; puede cambiar al confirmar."
              : "Monto estimado pendiente."}
        </span>
      )}
    </aside>
  );
}
