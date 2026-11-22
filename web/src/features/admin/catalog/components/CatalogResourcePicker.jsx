import { useId, useState } from "react";
import GuitarPartIcon from "../../../../shared/ui/GuitarPartIcon.jsx";
import {
  CATALOG_COMPONENT_TYPES,
  CATALOG_COMPONENT_TYPE_LABELS,
} from "../model/catalogFields.js";
import styles from "./CatalogResourcePicker.module.css";

const RESOURCE_DETAILS = Object.freeze({
  body: {
    label: "Cuerpo",
    description: "Completa un cuerpo de guitarra y sus requisitos de compatibilidad.",
  },
  neck: {
    label: CATALOG_COMPONENT_TYPE_LABELS.neck,
    description: "Configura sus características y elige los cuerpos compatibles.",
  },
  headstock: {
    label: CATALOG_COMPONENT_TYPE_LABELS.headstock,
    description: "Registra el clavijero y los cuerpos con los que puede combinarse.",
  },
  frets: {
    label: CATALOG_COMPONENT_TYPE_LABELS.frets,
    description: "Registra el número y los detalles de los trastes en el campo Descripción.",
  },
  pickup: {
    label: CATALOG_COMPONENT_TYPE_LABELS.pickup,
    description: "Añade una pastilla con sus características para el catálogo.",
  },
  electronics: {
    label: CATALOG_COMPONENT_TYPE_LABELS.electronics,
    description: "Describe el conjunto electrónico y sus conexiones en el campo Descripción.",
  },
  potentiometer: {
    label: CATALOG_COMPONENT_TYPE_LABELS.potentiometer,
    description: "Registra el tipo y valor del potenciómetro en el campo Descripción.",
  },
  jack: {
    label: CATALOG_COMPONENT_TYPE_LABELS.jack,
    description: "Añade el conector con los detalles que lo identifican.",
  },
  bridge: {
    label: CATALOG_COMPONENT_TYPE_LABELS.bridge,
    description: "Describe el tipo de puente y sus características principales.",
  },
});

const RESOURCE_TYPES = Object.freeze(["body", ...CATALOG_COMPONENT_TYPES]);

function ResourceOption({ selectedType, setSelectedType, type }) {
  const details = RESOURCE_DETAILS[type];
  const selected = selectedType === type;

  return (
    <label className={`${styles.option} ${selected ? styles.optionSelected : ""}`}>
      <input
        checked={selected}
        className={styles.radio}
        name="catalog-resource-type"
        onChange={() => setSelectedType(type)}
        type="radio"
        value={type}
      />
      <GuitarPartIcon category={type} className={styles.optionIcon} />
      <span className={styles.optionLabel}>{details.label}</span>
    </label>
  );
}

export default function CatalogResourcePicker({ onSelect }) {
  const [selectedType, setSelectedType] = useState("");
  const previewId = useId();
  const selectedDetails = selectedType ? RESOURCE_DETAILS[selectedType] : null;
  const selectionHintId = `${previewId}-selection-hint`;

  const handleContinue = () => {
    if (!selectedType) return;
    onSelect({
      resourceKind: selectedType === "body" ? "body" : "component",
      initialType: selectedType === "body" ? null : selectedType,
    });
  };

  return (
    <div className={styles.layout}>
      <div className={styles.selection}>
        <fieldset className={styles.fieldset}>
          <legend className={styles.visuallyHidden}>Tipo de recurso</legend>

          <div className={styles.group}>
            <h3 className={styles.groupHeading}>Cuerpo</h3>
            <ResourceOption
              selectedType={selectedType}
              setSelectedType={setSelectedType}
              type="body"
            />
          </div>

          <div className={styles.group}>
            <h3 className={styles.groupHeading}>Componentes</h3>
            <div className={styles.options}>
              {RESOURCE_TYPES.slice(1).map((type) => (
                <ResourceOption
                  key={type}
                  selectedType={selectedType}
                  setSelectedType={setSelectedType}
                  type={type}
                />
              ))}
            </div>
          </div>
        </fieldset>
      </div>

      <aside className={styles.preview} aria-labelledby={`${previewId}-next-step`}>
        <div className={styles.visual} aria-hidden="true">
          {selectedDetails ? (
            <GuitarPartIcon category={selectedType} className={styles.previewIcon} />
          ) : null}
        </div>

        <div className={styles.previewCopy} role="status" aria-atomic="true">
          <h3 className={styles.previewTitle}>
            {selectedDetails?.label ?? "Selecciona un tipo"}
          </h3>
          <p className={styles.previewDescription} id={selectionHintId}>
            {selectedDetails?.description ??
              "Elige una categoría para habilitar Continuar y abrir Datos básicos."}
          </p>
        </div>

        <div className={styles.nextStep}>
          <div className={styles.nextStepCopy}>
            <span className={styles.nextStepLabel} id={`${previewId}-next-step`}>
              Siguiente paso
            </span>
            <strong>Datos básicos</strong>
          </div>
          <button
            aria-describedby={!selectedDetails ? selectionHintId : undefined}
            className={`${styles.continueButton} catalog-admin-control catalog-admin-create`}
            disabled={!selectedDetails}
            onClick={handleContinue}
            type="button"
          >
            Continuar
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
