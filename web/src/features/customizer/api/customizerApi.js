import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  assertRecord,
  invalidResponse,
  isStableCode,
  MAX_CLP,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
  mapPageMetadata,
  nonNegativeInteger,
  optionalString,
  positiveInteger,
  requiredBoolean,
  requiredString,
  validatePageItems,
} from "../../../shared/api/responseValidation.js";
import {
  CUSTOMIZER_COMPONENT_CATEGORIES,
  CUSTOMIZER_STAGE_ORDER,
} from "../model/customizerStages.js";

const CUSTOMIZER_CATALOG_PATH = "/api/v1/catalog/customizer";
const CUSTOM_BUILDS_PATH = "/api/v1/custom-builds";
const CUSTOM_BUILD_STATUSES = new Set(["draft", "ordered", "archived"]);
const CUSTOMIZER_REQUIREMENTS = new Set(["required", "optional"]);

const hasOwn = (value, property) =>
  Object.prototype.hasOwnProperty.call(value, property);

const hasExactKeys = (value, expectedKeys) => {
  const actualKeys = Object.keys(value);
  return (
    actualKeys.length === expectedKeys.length &&
    expectedKeys.every((key) => hasOwn(value, key))
  );
};

const assertExactKeys = (value, expectedKeys, label) => {
  if (!hasExactKeys(value, expectedKeys)) {
    throw invalidResponse(`${label} response fields were invalid.`);
  }
  return value;
};

const throwIfAborted = (signal) => {
  if (signal?.aborted) {
    const error = new Error("The customizer request was aborted.");
    error.name = "AbortError";
    throw error;
  }
};

const requiredCatalogCode = (value, field) => {
  if (!isStableCode(value)) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value;
};

const optionalCatalogString = (value, field, maxLength) =>
  optionalString(value, field, { maxLength });

const mapStageRequirements = (value) => {
  const source = assertRecord(value, "stage_requirements");
  const requirements = {};

  for (const [category, requirement] of Object.entries(source)) {
    if (
      !CUSTOMIZER_COMPONENT_CATEGORIES.includes(category) ||
      !CUSTOMIZER_REQUIREMENTS.has(requirement)
    ) {
      throw invalidResponse("The stage_requirements response field was invalid.");
    }
    requirements[category] = requirement;
  }

  return Object.freeze(requirements);
};

const mapBody = (payload) => {
  const response = assertExactKeys(
    assertRecord(payload, "Customizer body"),
    [
      "code",
      "name",
      "description",
      "sale_price",
      "stock",
      "image_link",
      "stage_requirements",
    ],
    "Customizer body",
  );

  return Object.freeze({
    code: requiredCatalogCode(response.code, "code"),
    name: requiredString(response.name, "name", {
      minLength: 2,
      maxLength: 200,
    }),
    description: optionalCatalogString(response.description, "description", 500),
    priceClp: nonNegativeInteger(response.sale_price, "sale_price", MAX_CLP),
    stockAvailable: nonNegativeInteger(response.stock, "stock"),
    imageUrl: optionalCatalogString(response.image_link, "image_link"),
    stageRequirements: mapStageRequirements(response.stage_requirements),
  });
};

const mapComponent = (payload) => {
  const response = assertExactKeys(
    assertRecord(payload, "Customizer component"),
    [
      "code",
      "name",
      "type",
      "subtype",
      "sale_price",
      "stock",
      "description",
      "brand",
      "material",
      "image_link",
      "is_active",
      "compatible_body_codes",
    ],
    "Customizer component",
  );
  const type = requiredString(response.type, "type", {
    minLength: 2,
    maxLength: 50,
  });
  if (!CUSTOMIZER_COMPONENT_CATEGORIES.includes(type)) {
    throw invalidResponse("The type response field was invalid.");
  }
  if (!Array.isArray(response.compatible_body_codes)) {
    throw invalidResponse(
      "The compatible_body_codes response field was invalid.",
    );
  }

  const compatibleBodyCodes = response.compatible_body_codes.map((code) =>
    requiredCatalogCode(code, "compatible_body_codes"),
  );
  if (new Set(compatibleBodyCodes).size !== compatibleBodyCodes.length) {
    throw invalidResponse(
      "The compatible_body_codes response field was invalid.",
    );
  }

  return Object.freeze({
    code: requiredCatalogCode(response.code, "code"),
    name: requiredString(response.name, "name", {
      minLength: 2,
      maxLength: 100,
    }),
    type,
    subtype: optionalCatalogString(response.subtype, "subtype", 50),
    description: optionalCatalogString(response.description, "description", 500),
    priceClp: nonNegativeInteger(response.sale_price, "sale_price", MAX_CLP),
    stockAvailable: nonNegativeInteger(response.stock, "stock"),
    imageUrl: optionalCatalogString(response.image_link, "image_link"),
    isActive: requiredBoolean(response.is_active, "is_active"),
    brand: optionalCatalogString(response.brand, "brand", 50),
    material: optionalCatalogString(response.material, "material", 50),
    compatibleBodyCodes: Object.freeze(compatibleBodyCodes),
  });
};

const mapStageOrder = (value) => {
  if (
    !Array.isArray(value) ||
    value.length !== CUSTOMIZER_STAGE_ORDER.length ||
    value.some((stage, index) => stage !== CUSTOMIZER_STAGE_ORDER[index])
  ) {
    throw invalidResponse("The stage_order response field was invalid.");
  }
  return Object.freeze([...value]);
};

const assertUniqueCodes = (items, label) => {
  const codes = items.map((item) => item.code);
  if (new Set(codes).size !== codes.length) {
    throw invalidResponse(`${label} returned duplicate stable codes.`);
  }
};

const ASSEMBLY_REASONS = new Set([
  "bridge_rout", "jack_mount", "pickup_rout", "neck_tuner_fit", "control_cavity", "wiring",
]);

const invalidAssembly = () =>
  invalidResponse("The assembly_options response field was invalid.");

const mapAssemblyOptions = (value, bodiesByCode, components) => {
  const source = assertRecord(value, "assembly_options");
  if (!hasExactKeys(source, ["version", "options_by_body", "constraints"]) ||
      source.version !== 2 || !Array.isArray(source.constraints)) {
    throw invalidAssembly();
  }

  const componentsByCode = new Map(components.map((item) => [item.code, item]));
  const sourceOptions = assertRecord(source.options_by_body, "options_by_body");
  if (Object.keys(sourceOptions).length !== 3) throw invalidAssembly();

  const optionsByBody = Object.freeze(Object.fromEntries(
    Object.entries(sourceOptions).map(([bodyCode, stages]) => {
      const body = bodiesByCode.get(bodyCode);
      if (!body ||
          !hasExactKeys(assertRecord(stages, "body options"), CUSTOMIZER_COMPONENT_CATEGORIES)) {
        throw invalidAssembly();
      }
      const options = Object.fromEntries(Object.entries(stages).map(([category, codes]) => {
        if (body.stageRequirements[category] !== "required" ||
            !Array.isArray(codes) || codes.length !== 3 || new Set(codes).size !== 3 ||
            codes.some((code) => {
              const item = componentsByCode.get(code);
              return item?.type !== category || !item.isActive;
            })) {
          throw invalidAssembly();
        }
        return [category, Object.freeze([...codes])];
      }));
      return [bodyCode, Object.freeze(options)];
    }),
  ));

  const seen = new Set();
  const constraints = source.constraints.map((value) => {
    const row = assertExactKeys(assertRecord(value, "assembly constraint"), [
      "body_code", "category", "component_code", "requires_category", "allowed_codes", "reason_code",
    ], "assembly constraint");
    const stages = optionsByBody[row.body_code];
    const key = JSON.stringify([row.body_code, row.category, row.component_code, row.requires_category]);
    if (!CUSTOMIZER_COMPONENT_CATEGORIES.includes(row.category) ||
        !stages?.[row.category]?.includes(row.component_code) ||
        !ASSEMBLY_REASONS.has(row.reason_code) || !Array.isArray(row.allowed_codes) ||
        new Set(row.allowed_codes).size !== row.allowed_codes.length || seen.has(key)) {
      throw invalidAssembly();
    }

    if (row.requires_category === null) {
      if (row.allowed_codes.length > 0) throw invalidAssembly();
    } else if (!CUSTOMIZER_COMPONENT_CATEGORIES.includes(row.requires_category) ||
        row.requires_category === row.category || row.allowed_codes.length === 0 ||
        row.allowed_codes.some((code) => !stages[row.requires_category].includes(code))) {
      throw invalidAssembly();
    }

    const component = componentsByCode.get(row.component_code);
    if (component.compatibleBodyCodes.includes(row.body_code) !== (row.requires_category !== null)) {
      throw invalidAssembly();
    }
    seen.add(key);

    return Object.freeze({
      bodyCode: row.body_code,
      category: row.category,
      componentCode: row.component_code,
      requiresCategory: row.requires_category,
      allowedCodes: Object.freeze([...row.allowed_codes]),
      reasonCode: row.reason_code,
    });
  });

  for (const [bodyCode, stages] of Object.entries(optionsByBody)) {
    for (const [category, codes] of Object.entries(stages)) {
      for (const code of codes) {
        const isBlocked = seen.has(JSON.stringify([bodyCode, category, code, null]));
        if (componentsByCode.get(code).compatibleBodyCodes.includes(bodyCode) === isBlocked) {
          throw invalidAssembly();
        }
      }
    }
  }

  return Object.freeze({ version: 2, optionsByBody, constraints: Object.freeze(constraints) });
};

export const mapCustomizerCatalog = (payload) => {
  const response = assertRecord(payload, "Customizer catalog");
  const fields = ["stage_order", "bodies", "components"];
  if (hasOwn(response, "assembly_options")) fields.push("assembly_options");
  assertExactKeys(response, fields, "Customizer catalog");
  const stageOrder = mapStageOrder(response.stage_order);
  if (!Array.isArray(response.bodies) || !Array.isArray(response.components)) {
    throw invalidResponse("Customizer catalog collections were invalid.");
  }

  const bodies = response.bodies.map(mapBody);
  const components = response.components.map(mapComponent);
  assertUniqueCodes(bodies, "Customizer bodies");
  assertUniqueCodes(components, "Customizer components");

  const bodiesByCode = new Map(bodies.map((body) => [body.code, body]));
  for (const component of components) {
    for (const bodyCode of component.compatibleBodyCodes) {
      const body = bodiesByCode.get(bodyCode);
      if (!body || !hasOwn(body.stageRequirements, component.type)) {
        throw invalidResponse(
          "The component compatibility response field was invalid.",
        );
      }
    }
  }

  return Object.freeze({
    stageOrder,
    bodies: Object.freeze(bodies),
    components: Object.freeze(components),
    ...(hasOwn(response, "assembly_options")
      ? { assemblyOptions: mapAssemblyOptions(response.assembly_options, bodiesByCode, components) }
      : {}),
  });
};

const requireBuildId = (value) => {
  const buildId = Number(value);
  if (!Number.isSafeInteger(buildId) || buildId < 1) {
    throw new TypeError("Custom-build ID must be a positive integer.");
  }
  return buildId;
};

const mapSelections = (value) => {
  const source = assertRecord(value, "components");
  const selections = {};
  const componentCodes = new Set();

  for (const [category, componentCode] of Object.entries(source)) {
    if (
      !CUSTOMIZER_COMPONENT_CATEGORIES.includes(category) ||
      !isStableCode(componentCode) ||
      componentCodes.has(componentCode)
    ) {
      throw invalidResponse("The components response field was invalid.");
    }
    componentCodes.add(componentCode);
    selections[category] = componentCode;
  }

  return Object.freeze(selections);
};

const requiredTimestamp = (value, field) => {
  const timestamp = requiredString(value, field);
  if (Number.isNaN(Date.parse(timestamp))) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return timestamp;
};

const mapDisplayName = (value) => {
  if (value === null) return null;
  return requiredString(value, "display_name", { maxLength: 200 });
};

export const mapCustomBuild = (payload) => {
  const response = assertExactKeys(
    assertRecord(payload, "Custom-build"),
    [
      "build_id",
      "body_code",
      "components",
      "display_name",
      "total_price",
      "status",
      "revision",
      "created_at",
      "updated_at",
    ],
    "Custom-build",
  );
  const status = requiredString(response.status, "status");
  if (!CUSTOM_BUILD_STATUSES.has(status)) {
    throw invalidResponse("The status response field was invalid.");
  }

  return Object.freeze({
    buildId: positiveInteger(response.build_id, "build_id"),
    bodyCode: requiredCatalogCode(response.body_code, "body_code"),
    selections: mapSelections(response.components),
    displayName: mapDisplayName(response.display_name),
    totalPriceClp: nonNegativeInteger(response.total_price, "total_price", MAX_CLP),
    status,
    revision: positiveInteger(response.revision, "revision"),
    createdAt: requiredTimestamp(response.created_at, "created_at"),
    updatedAt: requiredTimestamp(response.updated_at, "updated_at"),
  });
};

const mapCustomBuildDraftPage = (payload, expectedPage, expectedPageSize) => {
  const response = assertExactKeys(
    assertRecord(payload, "Custom-build draft page"),
    ["items", "page", "page_size", "total"],
    "Custom-build draft page",
  );
  const sourceItems = validatePageItems(response, "Custom-build draft");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (
    metadata.pageSize !== expectedPageSize ||
    sourceItems.length > metadata.pageSize ||
    sourceItems.length > metadata.total
  ) {
    throw invalidResponse("Custom-build draft pagination metadata was inconsistent.");
  }

  const items = sourceItems.map((item) => {
    const build = mapCustomBuild(item);
    if (build.status !== "draft") {
      throw invalidResponse("The custom-build draft page included a non-draft build.");
    }
    return build;
  });

  return Object.freeze({
    ...metadata,
    items: Object.freeze(items),
  });
};

export async function loadCustomizerCatalog(signal) {
  throwIfAborted(signal);
  const response = await apiRequest(CUSTOMIZER_CATALOG_PATH, { signal });
  throwIfAborted(signal);
  return mapCustomizerCatalog(response);
}

const serializeDraft = ({ bodyCode, selections, displayName }) => ({
  body_code: requiredCatalogCode(bodyCode, "body_code"),
  components: selections,
  ...(typeof displayName === "string" && displayName.trim()
    ? { display_name: displayName.trim() }
    : {}),
});

export async function createCustomBuild({
  bodyCode,
  selections,
  displayName,
  signal,
}) {
  const response = await apiRequest(CUSTOM_BUILDS_PATH, {
    method: "POST",
    body: serializeDraft({ bodyCode, selections, displayName }),
    signal,
  });
  return mapCustomBuild(response);
}

export async function updateCustomBuild({
  buildId,
  bodyCode,
  selections,
  displayName,
  revision,
  signal,
}) {
  const response = await apiRequest(
    `${CUSTOM_BUILDS_PATH}/${requireBuildId(buildId)}`,
    {
      method: "PATCH",
      body: {
        ...serializeDraft({ bodyCode, selections, displayName }),
        revision,
      },
      signal,
    },
  );
  return mapCustomBuild(response);
}

export async function getCustomBuild(buildId, signal) {
  const response = await apiRequest(
    `${CUSTOM_BUILDS_PATH}/${requireBuildId(buildId)}`,
    { signal },
  );
  return mapCustomBuild(response);
}

export async function listCustomBuildDrafts({
  page = 1,
  pageSize = 24,
  signal,
} = {}) {
  const requestPage = positiveInteger(page, "page", MAX_PAGE_COUNT);
  const requestPageSize = positiveInteger(pageSize, "page_size", MAX_PAGE_SIZE);
  const params = new URLSearchParams({
    drafts_only: "true",
    page: String(requestPage),
    page_size: String(requestPageSize),
  });
  throwIfAborted(signal);
  const response = await apiRequest(`${CUSTOM_BUILDS_PATH}?${params.toString()}`, {
    signal,
  });
  throwIfAborted(signal);
  return mapCustomBuildDraftPage(response, requestPage, requestPageSize);
}
