import styles from "../OrderViews.module.css";

const SHIPMENT_STEPS = [
  { label: "En preparación", status: "preparing" },
  { label: "Enviado", status: "shipped" },
  { label: "Entregado", status: "delivered" },
];

export default function ShipmentProgress({ status, compact = false }) {
  if (status === "cancelled") {
    return (
      <p className={compact ? styles.shipmentCancelled : styles.trackingCancelled}>
        Este envío fue cancelado y no tendrá más actualizaciones.
      </p>
    );
  }

  const currentIndex = status === "pending"
    ? -1
    : status === "preparing"
      ? 0
      : SHIPMENT_STEPS.findIndex((step) => step.status === status);
  const progressClass = compact
    ? `${styles.steps} ${styles.shipmentSteps}`
    : styles.steps;

  return (
    <ol className={progressClass} aria-label="Progreso del envío">
      {SHIPMENT_STEPS.map((step, index) => {
        const completed = currentIndex > index;
        const current = currentIndex === index;
        const stepClasses = [
          styles.step,
          compact ? styles.shipmentStep : "",
          completed ? styles.stepComplete : "",
          current ? styles.stepCurrent : "",
        ].filter(Boolean).join(" ");
        const markClass = compact
          ? `${styles.stepMark} ${styles.shipmentStepMark}`
          : styles.stepMark;

        return (
          <li
            key={step.status}
            className={stepClasses}
            aria-current={current ? "step" : undefined}
          >
            <span className={markClass} aria-hidden="true">
              {completed ? "✓" : index + 1}
            </span>
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
