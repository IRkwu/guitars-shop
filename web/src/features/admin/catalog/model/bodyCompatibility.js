import { CATALOG_COMPONENT_TYPE_LABELS } from "./catalogFields.js";

export const optionCompatibility = (option, componentType) => {
  if (option.isActive !== true) {
    return { compatible: false, status: "Inactivo" };
  }
  if (!Object.prototype.hasOwnProperty.call(CATALOG_COMPONENT_TYPE_LABELS, componentType)) {
    return { compatible: false, status: "Selecciona una categoría para verificar la etapa." };
  }

  const requirement = option.stageRequirements?.[componentType];
  if (requirement !== "required" && requirement !== "optional") {
    return {
      compatible: false,
      status: `No admite la etapa ${CATALOG_COMPONENT_TYPE_LABELS[componentType]}.`,
    };
  }

  return {
    compatible: true,
    status: `Etapa ${CATALOG_COMPONENT_TYPE_LABELS[componentType]} ${requirement === "required" ? "requerida" : "opcional"}.`,
  };
};

const selectedStatus = (option, componentType) => {
  if (!option) {
    return "Sin verificar en los resultados actuales; no se infiere que el cuerpo sea inexistente o inactivo.";
  }
  const result = optionCompatibility(option, componentType);
  return result.compatible
    ? `Compatibilidad verificada. ${result.status}`
    : `${result.status} Se conserva como advertencia y puedes quitarlo.`;
};

export const selectedBodyItems = (codes, options, labels, componentType) =>
  codes.map((code) => {
    const option = options.find((entry) => entry.code === code) ?? null;
    return {
      code,
      name: option?.name ?? labels[code] ?? "Nombre no verificado",
      verified: Boolean(option && optionCompatibility(option, componentType).compatible),
      status: selectedStatus(option, componentType),
    };
  });
