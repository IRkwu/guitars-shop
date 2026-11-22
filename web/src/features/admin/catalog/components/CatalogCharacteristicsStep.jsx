import { useCallback } from "react";
import FormField from "../../../../shared/ui/forms/FormField.jsx";
import BodyCompatibilitySelector from "./BodyCompatibilitySelector.jsx";
import BodyRequirementsEditor from "./BodyRequirementsEditor.jsx";
import { useBodyCompatibilityOptions } from "../hooks/useBodyCompatibilityOptions.js";
import {
  CATALOG_COMPONENT_TYPE_LABELS,
  CATALOG_COMPONENT_TYPES,
  getCatalogFieldDescriptor,
} from "../model/catalogFields.js";
import { getCatalogFieldRuleMessage } from "../model/catalogMessages.js";

const GUITAR_FIELDS = Object.freeze(["woodType", "color", "fretCount"]);
const COMPONENT_FIELDS = Object.freeze(["subtype", "material", "brand"]);

const fieldError = (errors, resourceKind, field) => {
  const descriptor = getCatalogFieldDescriptor(resourceKind, field);
  const entry = errors?.fields?.find(
    (candidate) => candidate?.field === field || candidate?.field === descriptor?.apiKey
  );
  return entry?.rule ? getCatalogFieldRuleMessage(entry.rule) : "";
};

function GuitarCharacteristics({ busy, errors, inputs, onEdit, readOnly }) {
  return (
    <div className="catalog-characteristics">
      <p className="catalog-editor-intro">
        Registra las características físicas confirmadas de esta guitarra, sin añadir atributos fuera de su ficha actual.
      </p>
      <div className="catalog-editor-fields catalog-characteristics__fields">
        {GUITAR_FIELDS.map((field) => {
          const descriptor = getCatalogFieldDescriptor("guitar", field);
          const id = `catalog-editor-characteristic-${field}`;
          const disabled = busy || readOnly;
          const common = {
            className: "catalog-editor-input",
            disabled,
            id,
            onChange: (event) => onEdit(field, event.target.value),
          };

          return (
            <FormField
              className={`catalog-editor-form-field field-${field}`}
              error={fieldError(errors, "guitar", field)}
              id={id}
              key={field}
              label={descriptor.label}
            >
              {field === "fretCount" ? (
                <select
                  {...common}
                  onChange={(event) => onEdit(field, event.target.value)}
                  value={inputs?.[field] ?? ""}
                >
                  <option value="">Sin especificar</option>
                  {[21, 22, 23, 24].map((count) => (
                    <option key={count} value={count}>{count}</option>
                  ))}
                </select>
              ) : (
                <input
                  {...common}
                  autoComplete="off"
                  maxLength={descriptor.maxLength}
                  type="text"
                  value={inputs?.[field] ?? ""}
                />
              )}
            </FormField>
          );
        })}
      </div>
    </div>
  );
}

function ComponentCharacteristics({
  busy,
  errors,
  inputs,
  onEdit,
  readOnly,
  revision,
}) {
  const componentType = inputs?.type ?? null;
  const selectedCodes = Array.isArray(inputs?.compatibleBodyCodes)
    ? inputs.compatibleBodyCodes
    : [];
  const optionsState = useBodyCompatibilityOptions({
    category: componentType,
    selectedCodes,
  });
  const editWithBodyOptions = useCallback(
    (field, value) => onEdit(field, value, optionsState.options),
    [onEdit, optionsState.options]
  );
  const categoryLocked =
    revision?.baselineData === null || revision?.baselineData === undefined;
  const categoryDescriptor = getCatalogFieldDescriptor("component", "type");

  return (
    <div className="catalog-characteristics">
      <p className="catalog-editor-intro">
        Completa categoría, subtipo, material y marca. La compatibilidad se contrasta con cuerpos activos visibles; el servidor valida la publicación.
      </p>
      <div className="catalog-editor-fields catalog-characteristics__fields">
        <FormField
          className="catalog-editor-form-field field-component-category"
          error={fieldError(errors, "component", "type")}
          helpText={
            categoryLocked
              ? "La categoría queda fija según la selección inicial del recurso."
              : "Al cambiar la categoría se vuelven a revisar los cuerpos seleccionados."
          }
          helpPosition="after"
          id="catalog-editor-characteristic-type"
          label="Categoría del componente"
          required={categoryDescriptor.requiredAtPublication === true}
        >
          <select
            className="catalog-editor-input"
            disabled={busy || readOnly || categoryLocked}
            id="catalog-editor-characteristic-type"
            onChange={(event) => editWithBodyOptions("type", event.target.value || null)}
            value={componentType ?? ""}
          >
            <option disabled value="">Seleccionar categoría</option>
            {CATALOG_COMPONENT_TYPES.map((type) => (
              <option key={type} value={type}>{CATALOG_COMPONENT_TYPE_LABELS[type]}</option>
            ))}
          </select>
        </FormField>

        {COMPONENT_FIELDS.map((field) => {
          const descriptor = getCatalogFieldDescriptor("component", field);
          const id = `catalog-editor-characteristic-${field}`;
          return (
            <FormField
              className={`catalog-editor-form-field field-${field}`}
              error={fieldError(errors, "component", field)}
              id={id}
              key={field}
              label={descriptor.label}
            >
              <input
                autoComplete="off"
                className="catalog-editor-input"
                disabled={busy || readOnly}
                id={id}
                maxLength={descriptor.maxLength}
                onChange={(event) => editWithBodyOptions(field, event.target.value)}
                type="text"
                value={inputs?.[field] ?? ""}
              />
            </FormField>
          );
        })}
      </div>

      <BodyCompatibilitySelector
        busy={busy}
        componentType={componentType}
        onSelectionChange={(codes, selectedOption) => {
          if (selectedOption) optionsState.rememberSelectedLabel(selectedOption);
          editWithBodyOptions("compatibleBodyCodes", codes);
        }}
        optionsState={optionsState}
        readOnly={readOnly}
        selectedCodes={selectedCodes}
        validationMessage={fieldError(errors, "component", "compatibleBodyCodes")}
      />
    </div>
  );
}

export default function CatalogCharacteristicsStep({
  busy = false,
  errors,
  inputs,
  onEdit,
  query = {},
  readOnly = false,
  resourceKind,
  revision,
}) {
  if (resourceKind === "guitar") {
    return (
      <GuitarCharacteristics
        busy={busy}
        errors={errors}
        inputs={inputs}
        onEdit={onEdit}
        readOnly={readOnly}
      />
    );
  }
  if (resourceKind === "body") {
    return (
      <BodyRequirementsEditor
        bodyCode={revision?.code ?? inputs?.code}
        busy={busy}
        errors={errors}
        inputs={inputs}
        onEdit={onEdit}
        query={query}
        readOnly={readOnly}
      />
    );
  }
  if (resourceKind === "component") {
    return (
      <ComponentCharacteristics
        busy={busy}
        errors={errors}
        inputs={inputs}
        onEdit={onEdit}
        readOnly={readOnly}
        revision={revision}
      />
    );
  }
  return null;
}
