import { describeAssemblyOption, findAssemblyConflict } from "./customizerAssembly.js";
import {
  CUSTOMIZER_STAGE_COPY,
  CUSTOMIZER_STAGE_ORDER,
} from "./customizerStages.js";

const EMPTY_ITEMS = Object.freeze([]);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isCatalogItem = (item) => isRecord(item) && typeof item.code === "string";

const toCatalogMap = (items) =>
  new Map(
    (Array.isArray(items) ? items : [])
      .filter(isCatalogItem)
      .map((item) => [item.code, item]),
  );

const resolveBody = (state, bodiesOrBody) => {
  if (isRecord(bodiesOrBody) && typeof bodiesOrBody.code === "string") {
    return bodiesOrBody;
  }
  return toCatalogMap(bodiesOrBody).get(state?.bodyCode) ?? null;
};

const resolveStageOrder = (stageOrder) => {
  if (!Array.isArray(stageOrder)) return CUSTOMIZER_STAGE_ORDER;
  const seen = new Set();
  const valid = stageOrder.filter(
    (stage) =>
      typeof stage === "string" &&
      Object.prototype.hasOwnProperty.call(CUSTOMIZER_STAGE_COPY, stage) &&
      !seen.has(stage) &&
      seen.add(stage),
  );
  return valid.length > 0 ? valid : CUSTOMIZER_STAGE_ORDER;
};

const getRequirements = (body) =>
  isRecord(body?.stageRequirements) ? body.stageRequirements : null;

const getCompatibleOptions = (components, category, bodyCode) =>
  (Array.isArray(components) ? components : []).filter(
    (component) =>
      isCatalogItem(component) &&
      (!category || component.type === category) &&
      component.isActive !== false &&
      (!bodyCode ||
        (Array.isArray(component.compatibleBodyCodes) &&
          component.compatibleBodyCodes.includes(bodyCode))),
  );

const getStageState = ({
  category,
  body,
  bodyCode,
  requirement,
  selectedCode,
  options,
}) => {
  if (category === "body") {
    if (!bodyCode) return options.length > 0 ? "pending" : "unavailable";
    return body ? "selected" : "incompatible";
  }
  if (!body || requirement === null) return "not-applicable";
  if (selectedCode) {
    return options.some((option) => option.code === selectedCode && !option.blockReason)
      ? "selected"
      : "incompatible";
  }
  if (options.length === 0) return "unavailable";
  return requirement === "required" ? "pending" : "optional";
};

export const selectBody = (state, bodies) => resolveBody(state, bodies);

export const selectStageModels = (
  state,
  bodies,
  components,
  stageOrder = CUSTOMIZER_STAGE_ORDER,
  assemblyOptions,
) => {
  const body = selectBody(state, bodies);
  const bodyCode = state?.bodyCode ?? null;
  const requirements = getRequirements(body);
  const orderedStages = resolveStageOrder(stageOrder);
  const allBodyOptions = Array.isArray(bodies) ? bodies.filter(isCatalogItem) : EMPTY_ITEMS;
  const bodyOptions = assemblyOptions
    ? Object.keys(assemblyOptions.optionsByBody).map((code) => allBodyOptions.find((item) => item.code === code))
    : allBodyOptions;
  const assemblyStages = assemblyOptions?.optionsByBody[bodyCode];
  const componentsByCode = assemblyStages ? toCatalogMap(components) : null;

  return Object.freeze(
    orderedStages.map((category) => {
      const copy = CUSTOMIZER_STAGE_COPY[category];
      const isBodyStage = category === "body";
      const requirement = isBodyStage
        ? "required"
        : requirements && Object.prototype.hasOwnProperty.call(requirements, category)
          ? requirements[category]
          : null;
      const needsNeck =
        category === "headstock" && Boolean(body) && requirement !== null && !state?.selections?.neck;
      const options = isBodyStage
        ? bodyOptions
        : bodyCode && !needsNeck
          ? assemblyStages
            ? assemblyStages[category].map((code) => describeAssemblyOption({
              item: componentsByCode.get(code), state, body, bodies: bodyOptions,
              assembly: assemblyOptions, componentsByCode, components,
            }))
            : getCompatibleOptions(components, category, bodyCode)
          : EMPTY_ITEMS;
      const selectedCode = isBodyStage
        ? bodyCode
        : state?.selections?.[category] ?? null;

      return Object.freeze({
        category,
        label: copy.label,
        requirement,
        state: needsNeck ? "requires-neck" : getStageState({
          category,
          body,
          bodyCode,
          requirement,
          selectedCode,
          options,
        }),
        options: Object.freeze([...options]),
        mode: copy.mode,
        selectedCode,
        isEnabled: isBodyStage || Boolean(body && requirement !== null && !needsNeck),
      });
    }),
  );
};

export const selectSelectedItems = (state, components) => {
  const componentsByCode = toCatalogMap(components);
  const bodyCode = state?.bodyCode ?? null;
  return Object.freeze(
    Object.entries(state?.selections ?? {})
      .map(([category, code]) => {
        const component = componentsByCode.get(code);
        const compatible =
          component &&
          component.type === category &&
          (!bodyCode ||
            (Array.isArray(component.compatibleBodyCodes) &&
              component.compatibleBodyCodes.includes(bodyCode)));
        return compatible
          ? Object.freeze({ category, component })
          : null;
      })
      .filter(Boolean),
  );
};

const resolveMissingArguments = (state, bodiesOrBody, componentsOrRequired) => {
  if (isRecord(bodiesOrBody) && typeof bodiesOrBody.code === "string") {
    return {
      body: bodiesOrBody,
      components: Array.isArray(componentsOrRequired) &&
        componentsOrRequired.every((item) => isRecord(item))
        ? componentsOrRequired
        : EMPTY_ITEMS,
      requiredCategories: EMPTY_ITEMS,
    };
  }

  if (
    Array.isArray(bodiesOrBody) &&
    Array.isArray(componentsOrRequired) &&
    componentsOrRequired.every((item) => isRecord(item))
  ) {
    return {
      body: selectBody(state, bodiesOrBody),
      components: componentsOrRequired,
      requiredCategories: EMPTY_ITEMS,
    };
  }

  return {
    body: null,
    components: Array.isArray(bodiesOrBody) ? bodiesOrBody : EMPTY_ITEMS,
    requiredCategories: Array.isArray(componentsOrRequired)
      ? componentsOrRequired
      : EMPTY_ITEMS,
  };
};

export const selectMissingRequiredCategories = (
  state,
  bodiesOrBody,
  componentsOrRequired = EMPTY_ITEMS,
) => {
  const { body, components, requiredCategories } = resolveMissingArguments(
    state,
    bodiesOrBody,
    componentsOrRequired,
  );
  const requirements = getRequirements(body);
  const required = requirements
    ? Object.keys(requirements).filter((category) => requirements[category] === "required")
    : requiredCategories.filter((category) => typeof category === "string");
  const selectedCategories = new Set(
    selectSelectedItems(state, components).map(({ category }) => category),
  );

  return Object.freeze(
    required.filter((category) => !selectedCategories.has(category)),
  );
};

export const selectEstimatedPriceClp = (state, bodies, components) => {
  const body = selectBody(state, bodies);
  const selectedItems = selectSelectedItems(state, components);
  const prices = [body?.priceClp, ...selectedItems.map(({ component }) => component.priceClp)];

  if (
    !body ||
    prices.some((price) => !Number.isSafeInteger(price) || price < 0)
  ) {
    return null;
  }

  const total = prices.reduce((sum, price) => sum + price, 0);
  return Number.isSafeInteger(total) ? total : null;
};

export const selectPreviewLayers = (
  state,
  bodies,
  components,
  stageOrder = CUSTOMIZER_STAGE_ORDER,
) => {
  const body = selectBody(state, bodies);
  const selectedItems = selectSelectedItems(state, components);
  const order = new Map(resolveStageOrder(stageOrder).map((stage, index) => [stage, index]));
  const sortedItems = [...selectedItems].sort(
    (left, right) => (order.get(left.category) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(right.category) ?? Number.MAX_SAFE_INTEGER),
  );

  return Object.freeze([
    ...(body
      ? [
          Object.freeze({
            kind: "body",
            category: "body",
            code: body.code,
            name: body.name,
            imageUrl: body.imageUrl,
          }),
        ]
      : []),
    ...sortedItems.map(({ category, component }) =>
      Object.freeze({
        kind: "component",
        category,
        code: component.code,
        name: component.name,
        imageUrl: component.imageUrl,
      }),
    ),
  ]);
};

export const isPurchaseConfigurationValid = (configuration, bodies, components, assemblyOptions) => {
  if (
    !isRecord(configuration) ||
    Array.isArray(bodies) === false ||
    Array.isArray(components) === false
  ) {
    const body = configuration?.body;
    const missingRequiredCategories = configuration?.missingRequiredCategories;
    const selectedItems = configuration?.selectedItems;
    const selections = configuration?.selections;
    return Boolean(
      body &&
      Array.isArray(missingRequiredCategories) &&
      missingRequiredCategories.length === 0 &&
      Array.isArray(selectedItems) &&
      isRecord(selections) &&
      selectedItems.length === Object.keys(selections).length &&
      selectedItems.every(({ component }) =>
        component?.isActive === true &&
        component.stockAvailable > 0 &&
        Array.isArray(component.compatibleBodyCodes) &&
        component.compatibleBodyCodes.includes(body.code) &&
        Number.isSafeInteger(component.priceClp) &&
        component.priceClp >= 0,
      ) &&
      Number.isSafeInteger(body.priceClp) &&
      body.priceClp >= 0 &&
      body.stockAvailable > 0,
    );
  }

  const state = configuration;
  if (findAssemblyConflict(assemblyOptions, state.bodyCode, state.selections, { complete: true })) return false;
  const body = selectBody(state, bodies);
  const selectedItems = selectSelectedItems(state, components);
  const missingRequiredCategories = selectMissingRequiredCategories(
    state,
    bodies,
    components,
  );
  return isPurchaseConfigurationValid({
    body,
    missingRequiredCategories,
    selectedItems,
    selections: state.selections,
  });
};

export const selectAvailableComponentsByType = (components, bodyCode) => {
  const grouped = new Map();
  for (const component of getCompatibleOptions(components, null, bodyCode)) {
    const current = grouped.get(component.type) ?? [];
    current.push(component);
    grouped.set(component.type, current);
  }
  return new Map(
    [...grouped.entries()].map(([type, items]) => [
      type,
      Object.freeze([...items].sort((left, right) => left.code.localeCompare(right.code))),
    ]),
  );
};
