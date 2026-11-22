import { useEffect, useRef } from "react";

const STEPS = Object.freeze([
  { id: "basics", label: "Datos básicos" },
  { id: "characteristics", label: "Características" },
  { id: "image", label: "Imagen" },
  { id: "review", label: "Revisión" },
]);

export const CATALOG_EDITOR_STEPS = STEPS;

export default function CatalogWizard({
  activeStep,
  resourceKind,
  completedSteps = [],
  onChangeStep,
  readOnly = false,
  hasCharacteristicsContent = false,
  hasImageContent = false,
  hasReviewContent = false,
}) {
  const visibleSteps = STEPS.map((step) =>
    step.id === "image" && resourceKind === "guitar"
      ? { ...step, label: "Galería" }
      : step
  );
  const currentStep = visibleSteps.find((step) => step.id === activeStep) ?? visibleSteps[0];
  const currentButtonRef = useRef(null);
  const previousStepRef = useRef(currentStep.id);

  useEffect(() => {
    if (previousStepRef.current !== currentStep.id) currentButtonRef.current?.focus();
    previousStepRef.current = currentStep.id;
  }, [currentStep.id]);

  return (
    <section className="catalog-editor-wizard" aria-label="Pasos del editor">
      <ol className="catalog-editor-wizard__steps">
        {visibleSteps.map((step, index) => {
          const isCurrent = step.id === currentStep.id;
          const isComplete = completedSteps.includes(step.id);
          return (
            <li
              className="catalog-editor-wizard__item"
              data-current={isCurrent ? "true" : undefined}
              data-complete={isComplete ? "true" : undefined}
              key={step.id}
            >
              <button
                className="catalog-editor-wizard__step"
                type="button"
                ref={isCurrent ? currentButtonRef : undefined}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Paso ${index + 1}: ${step.label}${isComplete ? ", completado" : ", pendiente"}`}
                onClick={() => onChangeStep(step.id)}
              >
                <span className="catalog-editor-wizard__number" aria-hidden="true">
                  {isComplete ? "✓" : index + 1}
                </span>
                <span className="catalog-editor-wizard__label">{step.label}</span>
                <span className="catalog-editor-wizard__state">
                  {isComplete ? "Completado" : isCurrent ? "Actual" : "Pendiente"}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {activeStep === "basics" ||
        (activeStep === "characteristics" && hasCharacteristicsContent) ||
        (activeStep === "image" && hasImageContent) ||
        (activeStep === "review" && hasReviewContent) ? null : (
          <p className="catalog-editor-wizard__placeholder">
            {readOnly
              ? "La vista de este paso estará disponible en una próxima etapa del editor."
              : "Este paso conservará tus cambios mientras completas los datos básicos. Su contenido se habilitará en una próxima etapa del editor."}
          </p>
        )}
    </section>
  );
}
