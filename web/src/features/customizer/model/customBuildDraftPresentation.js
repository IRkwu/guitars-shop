import { selectStageModels } from "./customizerSelectors.js";

export const getCustomBuildDraftTitle = (build, catalog) => {
  const body = catalog?.bodies?.find((item) => item.code === build?.bodyCode);
  const displayName =
    typeof build?.displayName === "string" ? build.displayName.trim() : "";
  const bodyName = typeof body?.name === "string" ? body.name.trim() : "";
  return displayName || bodyName || "Guitarra personalizada";
};

export const parseCustomBuildDraftId = (value) => {
  if (typeof value !== "string" || !/^\d+$/u.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export const getCustomBuildDraftProgress = (build, catalog) => {
  const body = catalog?.bodies?.find((item) => item.code === build?.bodyCode);
  if (!body) {
    return Object.freeze({
      available: false,
      completed: 0,
      total: 0,
      pendingLabels: Object.freeze([]),
    });
  }

  const stageModels = selectStageModels(
    {
      bodyCode: build.bodyCode,
      selections: build.selections ?? {},
    },
    catalog.bodies,
    catalog.components,
    catalog.stageOrder,
    catalog.assemblyOptions,
  );
  const requiredStages = stageModels.filter(
    (stage) => stage.requirement === "required",
  );
  const pendingStages = requiredStages.filter(
    (stage) => stage.state !== "selected",
  );

  return Object.freeze({
    available: true,
    completed: requiredStages.length - pendingStages.length,
    total: requiredStages.length,
    pendingLabels: Object.freeze(pendingStages.map((stage) => stage.label)),
  });
};
