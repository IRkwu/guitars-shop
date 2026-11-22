import { useMemo } from "react";
import FormFieldNotice from "../../../../shared/ui/forms/FormFieldNotice.jsx";
import FormField from "../../../../shared/ui/forms/FormField.jsx";
import {
  CATALOG_COMPONENT_TYPES,
  getCatalogApiFieldDescriptor,
  getCatalogFieldDescriptor,
} from "../model/catalogFields.js";
import { getCatalogFieldRuleMessage } from "../model/catalogMessages.js";

const TYPE_LABELS = Object.freeze({
  neck: "Mástil",
  headstock: "Clavijero",
  frets: "Trastes",
  pickup: "Pastilla",
  electronics: "Electrónica",
  potentiometer: "Potenciómetro",
  jack: "Jack",
  bridge: "Puente",
});

const BASIC_FIELDS = Object.freeze({
  guitar: [
    "code",
    "model",
    "brand",
    "salePrice",
    "purchasePrice",
    "liquidationPrice",
    "stock",
    "description",
    "purchaseDate",
    "isActive",
  ],
  component: [
    "code",
    "name",
    "type",
    "brand",
    "salePrice",
    "purchasePrice",
    "stock",
    "description",
    "purchaseDate",
    "isActive",
  ],
  body: ["code", "name", "salePrice", "stock", "description", "isActive"],
});

const FIELD_IDS = Object.freeze(
  Object.fromEntries(
    [
      "code",
      "model",
      "name",
      "brand",
      "type",
      "salePrice",
      "purchasePrice",
      "liquidationPrice",
      "stock",
      "description",
      "purchaseDate",
      "isActive",
    ].map((field) => [field, `catalog-editor-field-${field}`])
  )
);
const FIELD_NOTICE_ID = "catalog-editor-error-summary";

const ERROR_RULES = (value) => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0]?.rule ?? value[0]?.message ?? null;
  if (value && typeof value === "object") return value.rule ?? value.message ?? null;
  return null;
};

const normalizeErrors = (errors, resourceKind) => {
  const result = {};
  const add = (fieldName, value) => {
    const descriptor =
      getCatalogFieldDescriptor(resourceKind, fieldName) ??
      getCatalogApiFieldDescriptor(resourceKind, fieldName);
    if (!descriptor) return;
    const raw = ERROR_RULES(value);
    if (!raw) return;
    result[descriptor.key] =
      typeof raw === "string" && raw.includes(" ")
        ? raw
        : getCatalogFieldRuleMessage(raw);
  };

  if (Array.isArray(errors?.fields)) {
    errors.fields.forEach((entry) => add(entry?.field, entry));
  } else if (errors && typeof errors === "object") {
    for (const [field, value] of Object.entries(errors)) add(field, value);
  }
  return result;
};

const fieldLabel = (descriptor) => {
  if (descriptor.key === "model") return "Modelo";
  if (descriptor.key === "isActive") return "Disponibilidad";
  return descriptor.label;
};

const fieldControl = ({ descriptor, value, disabled, onEdit }) => {
  const id = FIELD_IDS[descriptor.key];
  const common = {
    id,
    className: "catalog-editor-input",
    disabled,
    onChange: (event) => onEdit(descriptor.key, event.target.value),
  };

  if (descriptor.key === "type") {
    return (
      <input
        {...common}
        readOnly
        value={TYPE_LABELS[value] ?? (CATALOG_COMPONENT_TYPES.includes(value) ? value : "Sin seleccionar")}
      />
    );
  }
  if (descriptor.type === "clp" || descriptor.type === "stock") {
    return (
      <input
        {...common}
        type="number"
        min={descriptor.min}
        max={descriptor.max}
        step="1"
        inputMode="numeric"
        value={value ?? ""}
      />
    );
  }
  if (descriptor.key === "description") {
    return (
      <textarea
        {...common}
        maxLength={descriptor.maxLength}
        rows={4}
        value={value ?? ""}
      />
    );
  }
  if (descriptor.key === "purchaseDate") {
    return <input {...common} type="date" value={value ?? ""} />;
  }
  if (descriptor.key === "isActive") {
    return (
      <select
        {...common}
        value={value === true ? "active" : value === false ? "inactive" : ""}
        onChange={(event) =>
          onEdit(
            descriptor.key,
            event.target.value === "active"
              ? true
              : event.target.value === "inactive"
                ? false
                : null
          )
        }
      >
        <option value="">Sin definir</option>
        <option value="active">Activo</option>
        <option value="inactive">Inactivo</option>
      </select>
    );
  }

  const immutable = descriptor.key === "code" && disabled;
  return (
    <input
      {...common}
      type="text"
      autoComplete="off"
      maxLength={descriptor.maxLength}
      readOnly={immutable}
      value={value ?? ""}
    />
  );
};

export default function CatalogBasicsStep({
  busy = false,
  errors,
  focusKey,
  inputs,
  onEdit,
  readOnly = false,
  resourceKind,
  revision,
}) {
  const visibleErrors = useMemo(
    () => normalizeErrors(errors, resourceKind),
    [errors, resourceKind]
  );
  const blocked =
    readOnly || revision?.status === "published" || revision?.status === "discarded";
  const disabled = blocked || busy;
  const fields = (BASIC_FIELDS[resourceKind] ?? [])
    .map((field) => getCatalogFieldDescriptor(resourceKind, field))
    .filter(Boolean);
  const fieldIssues = fields.flatMap((descriptor) => {
    const field = descriptor.key;
    const message = visibleErrors[field];
    return message ? [{ field, targetId: FIELD_IDS[field], label: fieldLabel(descriptor), message }] : [];
  });

  return (
    <div className="catalog-editor-basics">
      <p className="catalog-editor-intro">
        Completa la identidad y los datos de inventario. Los campos incompletos pueden
        guardarse como borrador; la publicación exige los datos obligatorios.
      </p>
      <FormFieldNotice
        id={FIELD_NOTICE_ID}
        issues={fieldIssues}
        revision={focusKey}
        requiredPrefix="Para publicar, completa"
      />
      {errors?.message && fieldIssues.length === 0 ? (
        <p className="catalog-editor-inline-error" role="alert">
          {errors.message}
        </p>
      ) : null}
      <div className="catalog-editor-fields">
        {fields.map((descriptor) => {
          const field = descriptor.key;
          const immutableCode =
            field === "code" && revision?.baselineData !== null && revision?.baselineData !== undefined;
          const fieldDisabled = disabled || immutableCode || field === "type";
          const error = visibleErrors[field] ?? "";
          return (
            <FormField
              className={`catalog-editor-form-field is-${descriptor.type} field-${field}`}
              error={error}
              errorNoticeId={FIELD_NOTICE_ID}
              id={FIELD_IDS[field]}
              key={field}
              label={fieldLabel(descriptor)}
              helpText={
                immutableCode
                  ? "El código queda fijo después de la primera publicación."
                  : undefined
              }
              required={descriptor.requiredAtPublication === true}
            >
              {fieldControl({
                descriptor,
                value: inputs?.[field],
                disabled: fieldDisabled,
                onEdit,
              })}
            </FormField>
          );
        })}
      </div>
    </div>
  );
}
