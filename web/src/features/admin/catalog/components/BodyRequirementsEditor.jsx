import { Link } from "react-router-dom";
import { buildCatalogEditPath } from "../model/catalogQuery.js";
import { CATALOG_COMPONENT_TYPE_LABELS } from "../model/catalogFields.js";

const REQUIREMENT_CHOICES = Object.freeze([
  { value: "required", label: "Requerido" },
  { value: "optional", label: "Opcional" },
  { value: "not_applicable", label: "No aplica" },
]);

function updateStageRequirement(requirements, category, choice) {
  const next = { ...(requirements ?? {}) };
  if (choice === "not_applicable") delete next[category];
  else next[category] = choice;
  return next;
}

const stageRequirementError = (errors) =>
  errors?.fields?.find((entry) => entry?.field === "stage_requirements")?.rule ?? null;

function BodyStageInUseNotice({ bodyCode, details, query }) {
  if (
    !details ||
    details.bodyCode !== bodyCode ||
    !Array.isArray(details.components) ||
    details.components.length === 0
  ) {
    return null;
  }

  return (
    <section className="catalog-characteristics-warning catalog-body-requirements__usage" role="alert">
      <h3>Este cuerpo todavía se usa</h3>
      <p>
        El servidor bloqueó el cambio mientras estos componentes activos sigan siendo compatibles.
        Puedes abrir cada ficha; si hay cambios locales, el editor pedirá confirmación antes de salir.
      </p>
      <ul>
        {details.components.map((component) => (
          <li key={component.code}>
            <Link to={buildCatalogEditPath("component", component.code, query)}>
              Editar {component.name} ({component.code}) · {CATALOG_COMPONENT_TYPE_LABELS[component.type]}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function BodyRequirementsEditor({
  bodyCode,
  busy = false,
  errors,
  inputs,
  onEdit,
  query = {},
  readOnly = false,
}) {
  const requirements =
    inputs?.stageRequirements !== null &&
    typeof inputs?.stageRequirements === "object" &&
    !Array.isArray(inputs.stageRequirements)
      ? inputs.stageRequirements
      : {};
  const errorRule = stageRequirementError(errors);
  const stageErrorMessage = errorRule
    ? "Revisa los requisitos de las etapas antes de continuar."
    : "";

  return (
    <div className="catalog-body-requirements">
      <p className="catalog-editor-intro">
        Define qué etapas necesita este cuerpo. “No aplica” elimina la etapa del objeto guardado.
      </p>
      {stageErrorMessage ? (
        <p className="catalog-characteristics-warning" id="catalog-body-requirements-error" role="alert">
          {stageErrorMessage}
        </p>
      ) : null}

      <div className="catalog-body-requirements__rows">
        {Object.entries(CATALOG_COMPONENT_TYPE_LABELS).map(([category, label]) => {
          const selectedChoice = Object.prototype.hasOwnProperty.call(requirements, category)
            ? requirements[category]
            : "not_applicable";
          const fieldsetId = `catalog-body-requirement-${category}`;

          return (
            <fieldset
              aria-describedby={stageErrorMessage ? "catalog-body-requirements-error" : undefined}
              aria-invalid={stageErrorMessage ? "true" : undefined}
              className="catalog-body-requirements__row"
              disabled={busy || readOnly}
              key={category}
            >
              <legend>{label}</legend>
              <div className="catalog-body-requirements__choices">
                {REQUIREMENT_CHOICES.map((choice) => (
                  <label className="catalog-body-requirements__choice" key={choice.value}>
                    <input
                      checked={selectedChoice === choice.value}
                      name={fieldsetId}
                      onChange={() =>
                        onEdit(
                          "stageRequirements",
                          updateStageRequirement(requirements, category, choice.value)
                        )
                      }
                      type="radio"
                      value={choice.value}
                    />
                    <span>{choice.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>

      <BodyStageInUseNotice
        bodyCode={bodyCode}
        details={errors?.bodyStageInUse}
        query={query}
      />
    </div>
  );
}
