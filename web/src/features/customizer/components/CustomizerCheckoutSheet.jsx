import { useRef } from "react";
import Dialog from "../../../shared/ui/Dialog.jsx";
import CustomizerCheckout, { CustomizerCompletionStatus } from "./CustomizerCheckout.jsx";
import styles from "./CustomizerCheckoutSheet.module.css";

const TRIGGER_ID = "customizer-checkout-trigger";
const DIALOG_ID = "customizer-checkout-sheet";

export default function CustomizerCheckoutSheet({
  fallbackFocusRef,
  isOpen,
  onOpen,
  onClose,
  stageModels,
  ...checkoutProps
}) {
  const initialFocusRef = useRef(null);

  return (
    <>
      <button
        id={TRIGGER_ID}
        className={styles.trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={DIALOG_ID}
        onClick={onOpen}
      >
        <span className={styles.triggerLabel}>Revisar y finalizar</span>
        <span className={styles.triggerStatus}>
          <CustomizerCompletionStatus
            stageModels={stageModels}
            variant="trigger"
          />
        </span>
      </button>

      <Dialog
        id={DIALOG_ID}
        className={styles.sheet}
        open={isOpen}
        placement="bottom"
        title="Finaliza tu guitarra"
        closeLabel="Cerrar resumen de configuración"
        triggerId={TRIGGER_ID}
        initialFocusRef={initialFocusRef}
        fallbackFocusRef={fallbackFocusRef}
        onClose={onClose}
      >
        <CustomizerCheckout
          {...checkoutProps}
          idPrefix="customizer-sheet-checkout"
          initialFocusRef={initialFocusRef}
          stageModels={stageModels}
        />
      </Dialog>
    </>
  );
}
