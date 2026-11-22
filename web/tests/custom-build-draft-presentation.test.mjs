import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCustomBuildDraftProgress,
  getCustomBuildDraftTitle,
  parseCustomBuildDraftId,
} from "../src/features/customizer/model/customBuildDraftPresentation.js";

test("parses only positive safe integer draft ids", () => {
  assert.equal(parseCustomBuildDraftId("41"), 41);
  assert.equal(parseCustomBuildDraftId("0007"), 7);
  assert.equal(parseCustomBuildDraftId("0"), null);
  assert.equal(parseCustomBuildDraftId("-1"), null);
  assert.equal(parseCustomBuildDraftId("1.5"), null);
  assert.equal(parseCustomBuildDraftId("9007199254740992"), null);
  assert.equal(parseCustomBuildDraftId(" 41 "), null);
  assert.equal(parseCustomBuildDraftId(null), null);
});

test("prefers a trimmed draft name, then the current body name, then a safe fallback", () => {
  const catalog = { bodies: [{ code: "body-a", name: "Cuerpo actual" }] };
  assert.equal(
    getCustomBuildDraftTitle(
      { bodyCode: "body-a", displayName: "  Mi diseño  " },
      catalog,
    ),
    "Mi diseño",
  );
  assert.equal(
    getCustomBuildDraftTitle({ bodyCode: "body-a", displayName: "  " }, catalog),
    "Cuerpo actual",
  );
  assert.equal(
    getCustomBuildDraftTitle({ bodyCode: "retired-body" }, catalog),
    "Guitarra personalizada",
  );
});

test("reports required-stage progress with current catalog names", () => {
  const catalog = {
    bodies: [{
      code: "body-a",
      name: "Cuerpo actual",
      stageRequirements: { neck: "required", pickup: "optional" },
    }],
    components: [],
    stageOrder: ["body", "neck", "pickup"],
    assemblyOptions: undefined,
  };
  const progress = getCustomBuildDraftProgress(
    { bodyCode: "body-a", selections: {} },
    catalog,
  );

  assert.equal(progress.available, true);
  assert.equal(progress.completed, 1);
  assert.equal(progress.total, 2);
  assert.deepEqual(progress.pendingLabels, ["Mástil"]);
});

test("does not claim progress when the saved body is missing from the catalog", () => {
  const progress = getCustomBuildDraftProgress(
    { bodyCode: "retired-body", selections: {} },
    { bodies: [], components: [], stageOrder: [] },
  );

  assert.equal(progress.available, false);
  assert.equal(progress.total, 0);
  assert.deepEqual(progress.pendingLabels, []);
});
