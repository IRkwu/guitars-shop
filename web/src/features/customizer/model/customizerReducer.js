import { isStableCode } from "../../../shared/api/responseValidation.js";

import { findAssemblyConflict, validateAssemblyPair } from "./customizerAssembly.js";

export const initialCustomizerState = Object.freeze({
  bodyCode: null,
  selections: Object.freeze({}),
  displayName: null,
  draftId: null,
  revision: null,
  status: "idle",
  error: null,
  serverSnapshot: null,
  affectedCategories: Object.freeze([]),
  requiresExplicitSave: false,
});

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const normalizeCode = (value) => (isStableCode(value) ? value : null);

const normalizeCategory = (value) =>
  isStableCode(value) && value.length <= 50 ? value : null;

const removeHeadstockWithoutNeck = (selections) => {
  if (selections.neck || !selections.headstock) return false;
  delete selections.headstock;
  return true;
};

const normalizeSelections = (value, { preserveOrphanHeadstock = false } = {}) => {
  if (!isRecord(value)) return {};

  const selections = {};
  for (const [category, componentCode] of Object.entries(value)) {
    const normalizedCategory = normalizeCategory(category);
    const normalizedCode = normalizeCode(componentCode);
    if (normalizedCategory && normalizedCode) {
      selections[normalizedCategory] = normalizedCode;
    }
  }
  if (!preserveOrphanHeadstock) removeHeadstockWithoutNeck(selections);
  return selections;
};

const resolveBody = (bodyCode, action) => {
  if (isRecord(action?.body) && action.body.code === bodyCode) {
    return action.body;
  }
  if (Array.isArray(action?.bodies)) {
    return action.bodies.find((body) => body?.code === bodyCode) ?? null;
  }
  return null;
};

const bodyRequirements = (body) => {
  if (isRecord(body?.stageRequirements)) return body.stageRequirements;
  return null;
};

const getCompatibleSelections = (selections, components, bodyCode, body) => {
  const componentByCode = new Map(
    (Array.isArray(components) ? components : [])
      .filter((component) => isRecord(component) && isStableCode(component.code))
      .map((component) => [component.code, component]),
  );
  const requirements = bodyRequirements(body);
  const retained = {};
  const clearedCategories = [];

  for (const [category, componentCode] of Object.entries(
    normalizeSelections(selections),
  )) {
    const component = componentByCode.get(componentCode);
    const categoryIsApplicable =
      requirements === null || Object.prototype.hasOwnProperty.call(requirements, category);
    const compatible =
      Boolean(bodyCode) &&
      categoryIsApplicable &&
      component?.type === category &&
      Array.isArray(component.compatibleBodyCodes) &&
      component.compatibleBodyCodes.includes(bodyCode);

    if (compatible) retained[category] = componentCode;
    else clearedCategories.push(category);
  }

  clearedCategories.sort((left, right) => left.localeCompare(right));
  return { retained, clearedCategories };
};

const createCompatibilityDiagnostic = (clearedCategories) => {
  if (clearedCategories.length === 0) return null;
  const categoryText = clearedCategories.join(", ");
  return Object.freeze({
    code: "incompatible_selection",
    message:
      clearedCategories.length === 1
        ? `The ${categoryText} selection was cleared because it is not applicable or compatible with this body.`
        : `Selections in ${categoryText} were cleared because they are not applicable or compatible with this body.`,
    categories: Object.freeze([...clearedCategories]),
  });
};

const withSelections = (state, selections, error = null) => ({
  ...state,
  selections: Object.freeze({ ...selections }),
  error,
});

const normalizePositiveInteger = (value) =>
  Number.isSafeInteger(value) && value > 0 ? value : null;

const normalizeDisplayName = (value) =>
  typeof value === "string" ? value : null;

const createServerSnapshot = (build) => Object.freeze({
  bodyCode: normalizeCode(build?.bodyCode),
  selections: Object.freeze(normalizeSelections(build?.selections, {
    preserveOrphanHeadstock: true,
  })),
  displayName: normalizeDisplayName(build?.displayName),
});

const sameSelections = (left, right) => {
  const leftEntries = Object.entries(left ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const rightEntries = Object.entries(right ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return leftEntries.length === rightEntries.length &&
    leftEntries.every(([category, code], index) =>
      rightEntries[index]?.[0] === category && rightEntries[index]?.[1] === code);
};

export const isCustomizerDirty = (state) => {
  if (!isRecord(state)) return false;
  if (!state.serverSnapshot) {
    return Boolean(state.bodyCode || Object.keys(state.selections ?? {}).length || state.displayName);
  }
  return state.bodyCode !== state.serverSnapshot.bodyCode ||
    state.displayName !== state.serverSnapshot.displayName ||
    !sameSelections(state.selections, state.serverSnapshot.selections);
};

export const isSaveConfigurationEligible = ({
  state,
  body,
  selectedItems,
  missingRequiredCategories,
  assemblyOptions,
} = {}) => {
  const selections = state?.selections;
  if (
    !isRecord(state) ||
    !state.bodyCode ||
    !isRecord(body) ||
    body.stockAvailable <= 0 ||
    !Number.isSafeInteger(body.priceClp) ||
    body.priceClp < 0 ||
    !isRecord(selections) ||
    !Array.isArray(selectedItems) ||
    selectedItems.length !== Object.keys(selections).length ||
    !Array.isArray(missingRequiredCategories) ||
    findAssemblyConflict(assemblyOptions, state.bodyCode, selections)
  ) {
    return false;
  }

  if (selectedItems.some(({ component }) =>
    component?.isActive !== true ||
    component.stockAvailable <= 0 ||
    !Number.isSafeInteger(component.priceClp) ||
    component.priceClp < 0
  )) {
    return false;
  }

  return assemblyOptions !== undefined || missingRequiredCategories.length === 0;
};

const createDraftSelections = (build, action) => {
  const bodyCode = normalizeCode(build?.bodyCode);
  const body = resolveBody(bodyCode, {
    body: action.body,
    bodies: action.bodies,
  });
  const compatible = getCompatibleSelections(
    build?.selections,
    action.components,
    bodyCode,
    body,
  );
  const retained = { ...compatible.retained };
  const affectedCategories = new Set(compatible.clearedCategories);
  if (
    isRecord(build?.selections) &&
    isStableCode(build.selections.headstock) &&
    !isStableCode(build.selections.neck)
  ) {
    affectedCategories.add("headstock");
  }
  const componentsByCode = new Map(
    (Array.isArray(action.components) ? action.components : [])
      .filter((component) => isRecord(component) && isStableCode(component.code))
      .map((component) => [component.code, component]),
  );

  for (const [category, code] of Object.entries(retained)) {
    const component = componentsByCode.get(code);
    if (!component || component.isActive === false || component.stockAvailable <= 0) {
      delete retained[category];
      affectedCategories.add(category);
    }
  }

  if (removeHeadstockWithoutNeck(retained)) affectedCategories.add("headstock");
  let conflict = findAssemblyConflict(action.assemblyOptions, bodyCode, retained);
  while (conflict) {
    delete retained[conflict.category];
    affectedCategories.add(conflict.category);
    if (removeHeadstockWithoutNeck(retained)) affectedCategories.add("headstock");
    conflict = findAssemblyConflict(action.assemblyOptions, bodyCode, retained);
  }

  return {
    bodyCode,
    selections: retained,
    affectedCategories: [...affectedCategories].sort((left, right) => left.localeCompare(right)),
  };
};

export function customizerReducer(state, action) {
  switch (action?.type) {
    case "set-body": {
      const bodyCode = normalizeCode(action.bodyCode);
      if (!bodyCode) {
        return {
          ...state,
          bodyCode: null,
          selections: Object.freeze({}),
          error: null,
          status: "ready",
        };
      }

      const body = resolveBody(bodyCode, action);
      const { retained, clearedCategories } = getCompatibleSelections(
        state.selections,
        action.components,
        bodyCode,
        body,
      );
      let conflict = findAssemblyConflict(action.assemblyOptions, bodyCode, retained);
      while (conflict) {
        delete retained[conflict.category];
        clearedCategories.push(conflict.category);
        conflict = findAssemblyConflict(action.assemblyOptions, bodyCode, retained);
      }
      if (removeHeadstockWithoutNeck(retained)) clearedCategories.push("headstock");
      clearedCategories.sort((left, right) => left.localeCompare(right));
      return {
        ...state,
        bodyCode,
        selections: Object.freeze(retained),
        error: createCompatibilityDiagnostic(clearedCategories),
        status: "ready",
      };
    }

    case "set-selection": {
      const category = normalizeCategory(action.category);
      if (!category) return state;

      const nextSelections = normalizeSelections(state.selections);
      const componentCode = normalizeCode(action.componentCode);
      if (componentCode) {
        if (category === "headstock" && !nextSelections.neck) return state;
        nextSelections[category] = componentCode;
      } else {
        delete nextSelections[category];
        removeHeadstockWithoutNeck(nextSelections);
      }

      if (findAssemblyConflict(action.assemblyOptions, state.bodyCode, nextSelections)) return state;
      return withSelections({ ...state, status: "ready" }, nextSelections);
    }

    case "set-assembly-pair": {
      if (!state.selections.neck) return state;
      const selections = validateAssemblyPair(
        state, action.assemblyOptions, action.components ?? [],
        action.category, action.componentCode, action.otherCode,
      );
      return selections ? withSelections({ ...state, status: "ready" }, selections) : state;
    }

    case "clear-selection": {
      const category = normalizeCategory(action.category);
      if (!category) return state;
      const nextSelections = normalizeSelections(state.selections);
      delete nextSelections[category];
      removeHeadstockWithoutNeck(nextSelections);
      return withSelections({ ...state, status: "ready" }, nextSelections);
    }

    case "reset":
      return { ...initialCustomizerState };

    case "hydrate-config":
      return {
        ...state,
        bodyCode: normalizeCode(action.bodyCode),
        selections: Object.freeze(normalizeSelections(action.selections)),
        displayName: null,
        draftId: null,
        revision: null,
        status: "ready",
        error: null,
        serverSnapshot: null,
        affectedCategories: Object.freeze([]),
        requiresExplicitSave: false,
      };

    case "scope-reset": {
      const preserveConfiguration = action.preserveConfiguration === true;
      return {
        ...state,
        bodyCode: preserveConfiguration ? state.bodyCode : null,
        selections: preserveConfiguration ? state.selections : Object.freeze({}),
        displayName: null,
        draftId: null,
        revision: null,
        status: "idle",
        error: null,
        serverSnapshot: null,
        affectedCategories: Object.freeze([]),
        requiresExplicitSave: false,
      };
    }

    case "set-display-name":
      return {
        ...state,
        displayName: normalizeDisplayName(action.displayName),
        status: "ready",
        error: null,
      };

    case "hydrate-draft": {
      const build = action.build;
      if (!isRecord(build) || build.status !== "draft") return state;
      const snapshot = createServerSnapshot(build);
      const proposal = createDraftSelections(build, action);
      const affectedCategories = Object.freeze(proposal.affectedCategories);
      return {
        ...state,
        bodyCode: proposal.bodyCode,
        selections: Object.freeze(proposal.selections),
        displayName: snapshot.displayName,
        draftId: normalizePositiveInteger(build?.buildId),
        revision: normalizePositiveInteger(build?.revision),
        status: affectedCategories.length > 0 ? "ready" : "saved",
        error: createCompatibilityDiagnostic(affectedCategories),
        serverSnapshot: snapshot,
        affectedCategories,
        requiresExplicitSave: affectedCategories.length > 0,
      };
    }

    case "save-start":
      return { ...state, status: "saving", error: null };

    case "save-success": {
      const build = action.build;
      const snapshot = createServerSnapshot(build);
      return {
        ...state,
        bodyCode: snapshot.bodyCode,
        selections: Object.freeze(normalizeSelections(snapshot.selections)),
        displayName: snapshot.displayName,
        draftId: normalizePositiveInteger(build?.buildId),
        revision: normalizePositiveInteger(build?.revision),
        status: "saved",
        error: null,
        serverSnapshot: snapshot,
        affectedCategories: Object.freeze([]),
        requiresExplicitSave: false,
      };
    }

    case "save-error":
      return {
        ...state,
        status: action.error?.canReload ? "stale" : "error",
        error: action.error ?? null,
      };

    case "reload-success": {
      const build = action.build;
      const snapshot = createServerSnapshot(build);
      return {
        ...state,
        bodyCode: snapshot.bodyCode,
        selections: Object.freeze(normalizeSelections(snapshot.selections)),
        displayName: snapshot.displayName,
        draftId: normalizePositiveInteger(build?.buildId),
        revision: normalizePositiveInteger(build?.revision),
        status: "saved",
        error: null,
        serverSnapshot: snapshot,
        affectedCategories: Object.freeze([]),
        requiresExplicitSave: false,
      };
    }

    case "reload-error":
      return { ...state, status: "stale", error: action.error ?? null };

    default:
      return state;
  }
}

export { getCompatibleSelections };
