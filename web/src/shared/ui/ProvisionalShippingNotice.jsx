import styles from "./ProvisionalShippingNotice.module.css";
import {
  hasProvisionalShipping,
  PROVISIONAL_SHIPPING_DISCLOSURE,
  PROVISIONAL_SHIPPING_LABEL,
} from "../commerce/shipping.js";

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

export default function ProvisionalShippingNotice({ shipping, className }) {
  if (!hasProvisionalShipping(shipping)) return null;

  return (
    <aside
      className={mergeClasses(styles.notice, className)}
      aria-label="Información sobre el envío"
    >
      <strong className={styles.label}>{PROVISIONAL_SHIPPING_LABEL}</strong>
      <p className={styles.copy}>{PROVISIONAL_SHIPPING_DISCLOSURE}</p>
    </aside>
  );
}
