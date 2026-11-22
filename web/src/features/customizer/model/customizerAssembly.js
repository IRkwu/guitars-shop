import { CUSTOMIZER_STAGE_COPY } from "./customizerStages.js";

export function findAssemblyConflict(assembly, bodyCode, selections, { complete = false } = {}) {
  const options = assembly?.optionsByBody[bodyCode];
  if (!options || typeof options !== "object") return null;

  for (const [category, componentCode] of Object.entries(selections)) {
    if (!options[category]?.includes(componentCode)) {
      const pickupRout = category === "pickup" && Object.values(assembly.optionsByBody)
        .some((stages) => stages.pickup.includes(componentCode));
      return { category, componentCode, reasonCode: pickupRout ? "pickup_rout" : "component_not_offered" };
    }
  }

  const conflict = assembly.constraints.find((rule) => {
    if (rule.bodyCode !== bodyCode || selections[rule.category] !== rule.componentCode) return false;
    if (rule.requiresCategory === null) return true;
    const dependency = selections[rule.requiresCategory];
    return Boolean(dependency || complete) && !rule.allowedCodes.includes(dependency);
  });
  if (conflict) return conflict;

  const missing = Object.keys(options).find((category) => !selections[category]);
  return complete && missing ? { category: missing, reasonCode: "missing_required_categories" } : null;
}

const BRIDGE_MOUNTS = {
  "gotoh-gtc101-chrome": "la placa fija de cinco tornillos y cuerdas pasantes",
  "gotoh-510ts-fe1-chrome-42": "los dos pivotes y la cavidad del bloque de 42 mm",
  "gotoh-ge103b-t-ge101z-t-chrome": "los dos pares de insertos del puente y del cordal",
};

const JACK_MOUNTS = {
  "switchcraft-11-electrosocket": "el asiento lateral de la cazoleta roscada",
  "switchcraft-11-vintage-tele-cup": "el orificio lateral para la cazoleta Tele a presión",
  "switchcraft-11-oval-plate": "el asiento plano y los dos tornillos de la placa ovalada",
};

const PAIR_MODEL_NAMES = {
  "warmoth-strat-22-dots-sd91": "Strat",
  "warmoth-3-plus-3-22-trapezoids-sg381": "GN-W",
  "warmoth-meadowhawk-22-meadowhawk-sg301": "Meadowhawk",
  "gotoh-sd91-05m-inline6": "SD91-05M",
  "gotoh-sg381-05-3-plus-3": "SG381-05",
  "gotoh-sg301-20-3-plus-3": "SG301-20",
};

const pairName = (item) => PAIR_MODEL_NAMES[item.code] ?? item.name;

function describeConflict(rule, category, body, componentsByCode) {
  const item = componentsByCode.get(rule.componentCode);
  switch (rule.reasonCode) {
    case "bridge_rout":
      return `${body.name} no tiene ${BRIDGE_MOUNTS[rule.componentCode] ?? "el fresado para este puente"}.`;
    case "jack_mount":
      return `${body.name} no tiene ${JACK_MOUNTS[rule.componentCode] ?? "el asiento para este jack"}.`;
    case "control_cavity":
      return rule.category === "electronics"
        ? `${item.name} necesita 36,51 mm de profundidad. La cavidad Jazzmaster tiene 35,75 mm.`
        : `${item.name} requiere la placa Tele con separadores para el eje de 19,05 mm.`;
    case "neck_tuner_fit":
      return category === "neck"
        ? `${pairName(item)} no calza con este mástil.`
        : `Mástil compatible: ${rule.allowedCodes.map((code) => pairName(componentsByCode.get(code))).join(" o ")}.`;
    case "wiring":
      return `${item.name} necesita el retorno aislado de ${rule.allowedCodes.map((code) => componentsByCode.get(code)?.name).join(" o ")}.`;
    case "pickup_rout":
      return `${body.name} no tiene el fresado de esta pareja de pastillas.`;
    default:
      return `Esta pieza no está disponible para ${body.name}.`;
  }
}

const isInStock = (item) => item?.isActive !== false && item?.stockAvailable > 0;

export function validateAssemblyPair(state, assembly, components, category, code, otherCode) {
  const otherCategory = category === "neck" ? "headstock" : "neck";
  const neck = category === "neck" ? code : otherCode;
  const tuner = category === "headstock" ? code : otherCode;
  const rule = assembly?.constraints.find((candidate) =>
    candidate.bodyCode === state.bodyCode &&
    candidate.reasonCode === "neck_tuner_fit" &&
    candidate.category === "headstock" &&
    candidate.componentCode === tuner &&
    candidate.requiresCategory === "neck" &&
    candidate.allowedCodes.includes(neck),
  );
  if (!["neck", "headstock"].includes(category) || !rule ||
      ![code, otherCode].every((partCode) => isInStock(components.find((item) => item.code === partCode)))) {
    return null;
  }

  const selections = { ...state.selections, [category]: code, [otherCategory]: otherCode };
  return findAssemblyConflict(assembly, state.bodyCode, selections) ? null : selections;
}

export function describeAssemblyOption({ item, state, body, bodies, assembly, componentsByCode, components }) {
  const category = item.type;
  const selections = { ...state.selections, [category]: item.code };
  const rule = findAssemblyConflict(assembly, body.code, selections);
  if (!rule) return item;

  const blockReason = describeConflict(rule, category, body, componentsByCode);
  const currentCategory = rule.requiresCategory === null
    ? "body"
    : rule.category === category
      ? rule.requiresCategory
      : rule.category;
  const currentCode = currentCategory === "body"
    ? body.code
    : state.selections?.[currentCategory];
  const currentPart = currentCode
    ? { category: currentCategory, code: currentCode }
    : null;
  if (!isInStock(item)) return { ...item, blockReason, currentPart };
  let recovery;

  if (rule.reasonCode === "neck_tuner_fit") {
    const otherCategory = category === "neck" ? "headstock" : "neck";
    const other = assembly.optionsByBody[body.code][otherCategory]
      .map((code) => componentsByCode.get(code))
      .find(({ code }) => validateAssemblyPair(state, assembly, components, category, item.code, code));
    if (other) {
      recovery = {
        type: "pair",
        otherCode: other.code,
        label: `Montar ${pairName(item)} con ${pairName(other)}`,
        description: `${item.name} con ${other.name}`,
      };
    }
  } else if (rule.requiresCategory === null && rule.category === category) {
    const compatibleBodies = bodies
      .filter((candidate) => candidate.code !== body.code && isInStock(candidate) &&
        assembly.optionsByBody[candidate.code]?.[category].includes(item.code) &&
        item.compatibleBodyCodes.includes(candidate.code) &&
        !findAssemblyConflict(assembly, candidate.code, { [category]: item.code }));
    if (compatibleBodies.length) {
      recovery = {
        type: "stage",
        category: "body",
        bodyCodes: compatibleBodies.map(({ code }) => code),
        label: "Ir a Cuerpo",
      };
    }
  } else if (rule.reasonCode === "wiring") {
    const target = rule.category === category ? rule.requiresCategory : rule.category;
    const compatibleCodes = (assembly.optionsByBody[body.code]?.[target] ?? [])
      .filter((code) => {
        const candidate = componentsByCode.get(code);
        if (!isInStock(candidate)) return false;
        return !findAssemblyConflict(assembly, body.code, {
          ...state.selections,
          [category]: item.code,
          [target]: code,
        });
      });
    if (compatibleCodes.length) {
      recovery = {
        type: "stage",
        category: target,
        optionCodes: compatibleCodes,
        label: `Ir a ${CUSTOMIZER_STAGE_COPY[target].label}`,
      };
    }
  }
  return { ...item, blockReason, currentPart, recovery };
}
