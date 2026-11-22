import Dialog from "../../../shared/ui/Dialog.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import { resolveCustomizerAsset } from "../assets/customizerAssetManifest.js";
import styles from "./CustomizerCompatibilityDialog.module.css";

const EMPTY_STAGES = Object.freeze([]);

const findPart = (stageModels, category, code) => {
  const stage = stageModels.find((candidate) => candidate.category === category);
  const item = stage?.options.find((option) => option.code === code);
  return item ? { category, item, stageLabel: stage.label } : null;
};

function PartVisual({ part, label }) {
  const asset = resolveCustomizerAsset(part.category, part.item.code);
  const imageUrl = asset.thumbnailUrl ?? part.item.imageUrl ?? asset.url;

  return (
    <article className={styles.part} aria-label={`${label}: ${part.stageLabel}, ${part.item.name || part.item.code}`}>
      <span className={styles.visual} aria-hidden="true">
        {imageUrl ? <img src={imageUrl} alt="" /> : <span>◇</span>}
      </span>
      <span className={styles.partCopy}>
        <span className={styles.stageLabel}>{part.stageLabel}</span>
        <span className={styles.partName}>{part.item.name || part.item.code}</span>
      </span>
    </article>
  );
}

export default function CustomizerCompatibilityDialog({
  open,
  triggerId,
  fallbackFocusRef,
  stageModels = EMPTY_STAGES,
  requested,
  currentPart,
  blockReason,
  recovery,
  onClose,
  onAfterClose,
  onRecover,
  disabled = false,
}) {
  const current = currentPart
    ? findPart(stageModels, currentPart.category, currentPart.code)
    : null;
  const recoveryStage = recovery?.type === "stage"
    ? stageModels.find((stage) => stage.category === recovery.category)
    : null;
  let alternatives = [];
  let alternativesHeading = "Alternativas compatibles";

  if (requested && recovery?.type === "pair") {
    const pairedCategory = requested.category === "neck" ? "headstock" : "neck";
    alternatives = [findPart(stageModels, pairedCategory, recovery.otherCode)].filter(Boolean);
    alternativesHeading = "Pareja compatible";
  } else if (requested && recoveryStage && recovery.category === "body") {
    alternatives = (recovery.bodyCodes ?? [])
      .map((code) => findPart(stageModels, "body", code))
      .filter(Boolean);
    alternativesHeading = "Cuerpos compatibles";
  } else if (requested && recoveryStage) {
    alternatives = (recovery.optionCodes ?? [])
      .map((code) => findPart(stageModels, recovery.category, code))
      .filter(Boolean);
    alternativesHeading = `Opciones compatibles en ${recoveryStage.label}`;
  }

  return (
    <Dialog
      id="customizer-compatibility-dialog"
      className={styles.dialog}
      overlayClassName={styles.overlay}
      open={open}
      title="Motivo de incompatibilidad"
      closeLabel="Cerrar motivo de incompatibilidad"
      triggerId={triggerId}
      fallbackFocusRef={fallbackFocusRef}
      initialFocusSelector="[data-compatibility-requested]"
      onClose={onClose}
      onAfterClose={onAfterClose}
    >
      {requested ? (
        <>
          <div className={styles.content}>
            <section className={styles.requested} aria-labelledby="customizer-compatibility-requested">
              <h3
                className={styles.sectionTitle}
                id="customizer-compatibility-requested"
                data-compatibility-requested
                tabIndex={-1}
              >
                Quieres montar
              </h3>
              <PartVisual part={requested} label="Pieza solicitada" />
              <InlineAlert variant="warning" className={styles.reason}>
                {blockReason}
              </InlineAlert>
            </section>

            {current || alternatives.length > 0 ? (
              <div className={`${styles.context} ${current && alternatives.length > 0 ? styles.contextComparison : ""}`}>
                {current ? (
                  <section className={styles.group} aria-labelledby="customizer-compatibility-current">
                    <h3 className={styles.sectionTitle} id="customizer-compatibility-current">Pieza actual</h3>
                    <PartVisual part={current} label="Pieza actual" />
                  </section>
                ) : null}

                {alternatives.length > 0 ? (
                  <section className={styles.group} aria-labelledby="customizer-compatibility-alternatives">
                    <h3 className={styles.sectionTitle} id="customizer-compatibility-alternatives">{alternativesHeading}</h3>
                    <ul className={styles.alternatives}>
                      {alternatives.map((part) => (
                        <li key={`${part.category}:${part.item.code}`}>
                          <PartVisual part={part} label={alternativesHeading} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>

          <footer className={styles.actions}>
            <button className={styles.cancelButton} type="button" onClick={onClose}>
              {recovery ? "Cancelar" : "Cerrar"}
            </button>
            {recovery ? (
              <button
                className={styles.recoveryButton}
                type="button"
                aria-label={recovery.description
                  ? `${recovery.label}. ${recovery.description}`
                  : undefined}
                disabled={disabled}
                onClick={onRecover}
              >
                {recovery.label}
              </button>
            ) : null}
          </footer>
        </>
      ) : null}
    </Dialog>
  );
}
