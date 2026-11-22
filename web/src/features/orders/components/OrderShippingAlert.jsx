import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import {
  hasProvisionalShipping,
  PROVISIONAL_SHIPPING_LABEL,
} from "../../../shared/commerce/shipping.js";
import styles from "../OrderViews.module.css";

export default function OrderShippingAlert({ shipping }) {
  if (!hasProvisionalShipping(shipping)) return null;

  return (
    <InlineAlert variant="warning" className={styles.shippingAlert}>
      <span>
        <strong>{PROVISIONAL_SHIPPING_LABEL}.</strong> El importe de $0 se confirmará antes del despacho. No significa que el envío sea gratis.
      </span>
    </InlineAlert>
  );
}
