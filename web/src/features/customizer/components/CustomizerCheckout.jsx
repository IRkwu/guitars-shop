import Disclosure from "../../../shared/ui/Disclosure.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import { formatPrice } from "../../../utils/common.js";
import CustomizerActionBar from "./CustomizerActionBar.jsx";
import styles from "./CustomizerCheckout.module.css";

const EMPTY_ITEMS = Object.freeze([]);

const setRefValue = (ref, value) => {
  if (typeof ref === "function") {
    ref(value);
  } else if (ref && typeof ref === "object") {
    ref.current = value;
  }
};

const toIdPart = (value) =>
  String(value ?? "customizer-checkout")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-");

const formatContribution = (priceClp) =>
  Number.isSafeInteger(priceClp) && priceClp >= 0
    ? formatPrice(priceClp)
    : "Precio pendiente";

const getCheckoutCompletion = (stageModels) => {
  const stages = Array.isArray(stageModels) ? stageModels : EMPTY_ITEMS;
  const requiredStages = stages.filter(
    (stage) => stage?.requirement === "required",
  );
  const completedCount = requiredStages.filter(
    (stage) => stage?.state === "selected",
  ).length;
  const totalCount = requiredStages.length;

  return Object.freeze({
    completedCount,
    totalCount,
    isComplete: totalCount > 0 && completedCount === totalCount,
  });
};

export function CustomizerCompletionStatus({
  stageModels,
  variant = "checkout",
}) {
  const completion = getCheckoutCompletion(stageModels);
  const pendingCount = completion.totalCount - completion.completedCount;
  const copy = completion.isComplete
    ? variant === "trigger"
      ? `${completion.completedCount} de ${completion.totalCount} completas · Lista para continuar`
      : "Configuración completa"
    : variant === "trigger"
      ? `${completion.completedCount} de ${completion.totalCount} completas · Revisa lo pendiente`
      : pendingCount === 1
        ? "1 etapa pendiente"
        : `${pendingCount} etapas pendientes`;

  return copy;
}

export default function CustomizerCheckout({
  idPrefix,
  initialFocusRef,
  focusBoundaryRef,
  body,
  selectedItems,
  stageModels,
  estimatedPriceClp,
  serverTotalPriceClp,
  missingRequiredCategories,
  state,
  authStatus,
  isSaving,
  isPurchasing,
  canPurchase,
  compatibilityNotice,
  purchaseFeedback,
  onPurchase,
  onRequireLogin,
  onReload,
}) {
  const safeIdPrefix = toIdPart(idPrefix);
  const safeStages = Array.isArray(stageModels) ? stageModels : EMPTY_ITEMS;
  const safeSelectedItems = Array.isArray(selectedItems)
    ? selectedItems
    : EMPTY_ITEMS;
  const selectedByCategory = new Map(
    safeSelectedItems.map((item) => [item.category, item]),
  );
  const bodyStage = safeStages.find((stage) => stage?.category === "body");
  const componentStages = safeStages.filter(
    (stage) => stage?.category !== "body",
  );
  const stageLabels = new Map(
    safeStages.map((stage) => [stage.category, stage.label]),
  );
  const missingLabels = [
    ...new Set(
      (Array.isArray(missingRequiredCategories)
        ? missingRequiredCategories
        : EMPTY_ITEMS
      ).map((category) => stageLabels.get(category) || "Etapa obligatoria"),
    ),
  ];
  const completion = getCheckoutCompletion(safeStages);
  const receiptItems = [
    ...(body
      ? [{
          category: "body",
          label: bodyStage?.label || "Cuerpo",
          name: body.name || "Cuerpo seleccionado",
          priceClp: body.priceClp,
        }]
      : []),
    ...componentStages.flatMap((stage) => {
      const component = selectedByCategory.get(stage.category)?.component;
      return component
        ? [{
            category: stage.category,
            label: stage.label || "Etapa de configuración",
            name: component.name || "Componente seleccionado",
            priceClp: component.priceClp,
          }]
        : [];
    }),
  ];
  const errorMessage =
    compatibilityNotice ||
    (state?.error
      ? presentError(
          state.error,
          "No pudimos actualizar la configuración personalizada.",
          "customizer",
        )
      : "");
  const errorVariant =
    state?.error?.code === "incompatible_selection" ? "warning" : "request";
  const feedbackClass = purchaseFeedback
    ? {
        progress: styles.feedbackProgress,
        success: styles.feedbackSuccess,
        error: styles.feedbackError,
      }[purchaseFeedback.kind] || styles.feedbackError
    : "";
  const focusTarget = errorMessage
    ? "state-error"
    : purchaseFeedback?.kind === "error"
      ? "purchase-error"
      : "heading";

  return (
    <section
      className={styles.checkout}
      aria-labelledby={`${safeIdPrefix}-title`}
      data-checkout-complete={completion.isComplete ? "true" : "false"}
    >
      <div className={styles.heading}>
        <p className={styles.eyebrow}>Resumen de configuración</p>
        <h2
          id={`${safeIdPrefix}-title`}
          ref={(element) => {
            setRefValue(focusBoundaryRef, element);
            if (focusTarget === "heading") {
              setRefValue(initialFocusRef, element);
            }
          }}
          tabIndex={focusBoundaryRef || focusTarget === "heading" ? 0 : undefined}
        >
          Tus selecciones
        </h2>
        <p className={styles.completionStatus}>
          <CustomizerCompletionStatus stageModels={safeStages} />
        </p>
      </div>

      <div className={styles.selectionContent}>
        <p className={styles.contributionHeading}>Aportes estimados por pieza</p>
        {receiptItems.length > 0 ? (
          <ul className={styles.list}>
            {receiptItems.map((item) => (
              <li key={item.category}>
                <span className={styles.rowStage}>{item.label}</span>
                <strong className={styles.rowName}>{item.name}</strong>
                <span className={styles.rowPrice}>{formatContribution(item.priceClp)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.emptySelection}>Aún no eliges piezas.</p>
        )}
      </div>

      <Disclosure
        id={`${safeIdPrefix}-details`}
        className={styles.details}
        buttonClassName={styles.detailsToggle}
        contentClassName={styles.detailsContent}
        label={
          <>
            <span>Precio y disponibilidad</span>
            <span className={styles.detailsIcon} aria-hidden="true">⌄</span>
          </>
        }
      >
        <p className={styles.disclaimer}>
          Guardar un borrador no reserva stock. La disponibilidad y el precio final se validan nuevamente al añadir la configuración al carrito.
        </p>
      </Disclosure>

      <div className={styles.feedbackRegion}>
        {missingLabels.length > 0 ? (
          <InlineAlert variant="warning" className={styles.warning}>
            Faltan etapas obligatorias: {missingLabels.join(", ")}. Completa estas selecciones para habilitar la compra.
          </InlineAlert>
        ) : null}

        {errorMessage ? (
          <InlineAlert
            id={`${safeIdPrefix}-error`}
            ref={focusTarget === "state-error" ? initialFocusRef : undefined}
            tabIndex={focusTarget === "state-error" ? 0 : undefined}
            variant={errorVariant}
            aria-live={compatibilityNotice ? "off" : undefined}
            className={styles.error}
          >
            <p>{errorMessage}</p>
            {state.status === "stale" ? (
              <button type="button" onClick={() => void onReload()} disabled={isSaving}>
                Recargar el borrador más reciente
              </button>
            ) : null}
          </InlineAlert>
        ) : null}

        {state?.status === "saved" && !errorMessage ? (
          <InlineAlert variant="success" className={styles.success}>
            Borrador guardado. La revisión del servidor es {state.revision}.
          </InlineAlert>
        ) : null}

        {purchaseFeedback ? (
          <InlineAlert
            id={`${safeIdPrefix}-purchase-feedback`}
            ref={focusTarget === "purchase-error" ? initialFocusRef : undefined}
            tabIndex={focusTarget === "purchase-error" ? 0 : undefined}
            variant={purchaseFeedback.kind === "error" ? "request" : purchaseFeedback.kind === "success" ? "success" : "warning"}
            className={`${styles.feedback} ${feedbackClass}`}
          >
            {purchaseFeedback.message}
          </InlineAlert>
        ) : null}
      </div>

      <CustomizerActionBar
        estimatedPriceClp={estimatedPriceClp}
        serverTotalPriceClp={serverTotalPriceClp}
        authStatus={authStatus}
        isPurchasing={isPurchasing}
        canPurchase={canPurchase}
        onPurchase={onPurchase}
        onRequireLogin={onRequireLogin}
      />
    </section>
  );
}
