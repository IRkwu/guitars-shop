import StatusBadge from "../../../shared/ui/data/StatusBadge.jsx";
import { statusLabel } from "../model/orderPresentation.js";
import styles from "../OrderViews.module.css";

export default function OrderStatusBadge({ status }) {
  return (
    <StatusBadge
      className={styles.status}
      status={status}
      label={statusLabel(status)}
    />
  );
}
