import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import { createServer } from "vite";
import { findAssemblyConflict } from "../src/features/customizer/model/customizerAssembly.js";
import { customizerReducer, initialCustomizerState } from "../src/features/customizer/model/customizerReducer.js";
import { isPurchaseConfigurationValid, selectPreviewLayers, selectStageModels } from "../src/features/customizer/model/customizerSelectors.js";

const fixture = JSON.parse(await readFile(new URL("./fixtures/customizer-distinct-options.json", import.meta.url), "utf8"));
const { valid_examples: validExamples, negative_examples: negativeExamples, ...payload } = fixture;
const vite = await createServer({
  configFile: false,
  envDir: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("http://127.0.0.1") },
  server: { middlewareMode: true, hmr: false, watch: null },
});
after(() => vite.close());
const { mapCustomizerCatalog } = await vite.ssrLoadModule("/src/features/customizer/api/customizerApi.js");
const catalog = mapCustomizerCatalog(payload);
const { bodies, components, stageOrder, assemblyOptions } = catalog;
const [strat, tele, jazzmaster] = bodies.map(({ code }) => code);
const options = assemblyOptions.optionsByBody;
const stages = (state, source = catalog) => selectStageModels(
  state, source.bodies, source.components, source.stageOrder, source.assemblyOptions,
);
const option = (state, category, code, source) =>
  stages(state, source).find((stage) => stage.category === category).options.find((item) => item.code === code);
const assemblyState = (bodyCode, selections = {}) => ({ ...initialCustomizerState, bodyCode, selections });
const dispatch = (state, action) => customizerReducer(state, { bodies, components, assemblyOptions, ...action });

test("catálogo v2 preserva orden, candidatos bloqueados y compatibilidad v1", async () => {
  for (const bodyCode of [strat, tele, jazzmaster]) {
    for (const stage of stages(assemblyState(bodyCode))) {
      const expected = stage.category === "body" ? [strat, tele, jazzmaster] : options[bodyCode][stage.category];
      assert.equal(expected.length, 3);
      assert.deepEqual(stage.options.map(({ code }) => code), expected);
    }
  }
  const legacyPayload = JSON.parse(await readFile(
    new URL("./fixtures/customizer-catalog-line-art.json", import.meta.url), "utf8",
  ));
  const legacyCatalog = mapCustomizerCatalog(legacyPayload);
  assert.equal(legacyCatalog.assemblyOptions, undefined);
  const mixed = mapCustomizerCatalog({
    ...payload,
    bodies: [...payload.bodies, ...legacyPayload.bodies],
    components: [...payload.components, ...legacyPayload.components.filter((item) =>
      !components.some(({ code }) => code === item.code))],
  });
  assert.deepEqual(stages(initialCustomizerState, mixed)[0].options.map(({ code }) => code), [strat, tele, jazzmaster]);
  const legacyBody = legacyCatalog.bodies[0].code;
  assert.ok(stages(assemblyState(legacyBody), mixed).find(({ category }) => category === "neck").options.length > 0);
});

test("rechaza extensiones v2 incoherentes", () => {
  const changes = [
    (raw) => { raw.assembly_options.version = 1; },
    (raw) => { delete raw.assembly_options.options_by_body[tele]; },
    (raw) => { raw.assembly_options.options_by_body[strat].jack.pop(); },
    (raw) => { raw.assembly_options.options_by_body[tele].neck[1] = raw.components.find(({ type }) => type === "jack").code; },
    (raw) => { raw.assembly_options.constraints.pop(); raw.assembly_options.constraints[0].body_code = "absent-body"; },
    (raw) => { raw.assembly_options.constraints.shift(); },
    (raw) => { raw.assembly_options.constraints.push(raw.assembly_options.constraints[0]); },
    (raw) => { raw.assembly_options.constraints.find((rule) => rule.requires_category).allowed_codes = ["invented-component"]; },
  ];
  for (const change of changes) {
    const raw = structuredClone(payload);
    change(raw);
    assert.throws(() => mapCustomizerCatalog(raw), /assembly_options/);
  }
});

test("coincide con los armados válidos y cada regla negativa del fixture API", () => {
  for (const { body_code: bodyCode, selections } of validExamples) {
    assert.equal(findAssemblyConflict(assemblyOptions, bodyCode, selections, { complete: true }), null);
    assert.equal(isPurchaseConfigurationValid(assemblyState(bodyCode, selections), bodies, components, assemblyOptions), true);
    assert.equal(selectPreviewLayers(assemblyState(bodyCode, selections), bodies, components, stageOrder).length, 9);
  }
  for (const { body_code: bodyCode, selections, expected_constraint: rule } of negativeExamples) {
    const conflict = findAssemblyConflict(assemblyOptions, bodyCode, selections, { complete: true });
    assert.equal(conflict.reasonCode, rule.reason_code);
    assert.equal(conflict.category, rule.category);
    assert.equal(conflict.requiresCategory, rule.requires_category);
    assert.equal(conflict.componentCode, rule.component_code);
    assert.equal(isPurchaseConfigurationValid(assemblyState(bodyCode, selections), bodies, components, assemblyOptions), false);
  }
  const [stratPickup] = options[strat].pickup;
  assert.equal(findAssemblyConflict(assemblyOptions, tele, { pickup: stratPickup }).reasonCode, "pickup_rout");
  const [headstock] = options[strat].headstock;
  assert.equal(findAssemblyConflict(assemblyOptions, strat, { headstock }), null);
  assert.equal(findAssemblyConflict(assemblyOptions, strat, { headstock }, { complete: true }).reasonCode, "neck_tuner_fit");
});

test("bloquea selección y sólo cambia ambas piezas de la pareja documentada", () => {
  const { selections } = validExamples.find(({ body_code }) => body_code === tele);
  const state = assemblyState(tele, selections);
  const nextNeck = options[tele].neck.find((code) => code !== selections.neck);
  const nextHeadstock = options[tele].headstock[options[tele].neck.indexOf(nextNeck)];
  assert.strictEqual(dispatch(state, { type: "set-selection", category: "neck", componentCode: nextNeck }), state);
  const neck = option(state, "neck", nextNeck);
  assert.ok(neck.blockReason);
  assert.deepEqual(neck.currentPart, { category: "headstock", code: selections.headstock });
  assert.equal(neck.recovery.otherCode, nextHeadstock);
  const headstock = option(state, "headstock", nextHeadstock);
  assert.ok(headstock.blockReason);
  assert.deepEqual(headstock.currentPart, { category: "neck", code: selections.neck });
  assert.equal(headstock.recovery.otherCode, nextNeck);

  const wrongPair = dispatch(state, { type: "set-assembly-pair", category: "neck", componentCode: nextNeck, otherCode: selections.headstock });
  assert.strictEqual(wrongPair, state);
  const rightPair = dispatch(state, { type: "set-assembly-pair", category: "neck", componentCode: nextNeck, otherCode: nextHeadstock });
  assert.deepEqual(rightPair.selections, { ...selections, neck: nextNeck, headstock: nextHeadstock });
  assert.equal(selectPreviewLayers(rightPair, bodies, components, stageOrder).length, 9);

  const soldOutPayload = structuredClone(payload);
  soldOutPayload.components.find(({ code }) => code === nextHeadstock).stock = 0;
  const soldOut = mapCustomizerCatalog(soldOutPayload);
  assert.equal(option(state, "neck", nextNeck, soldOut).recovery, undefined);
  assert.equal(option(state, "headstock", nextHeadstock, soldOut).stockAvailable, 0);
  assert.strictEqual(customizerReducer(state, {
    type: "set-assembly-pair", category: "neck", componentCode: nextNeck,
    otherCode: nextHeadstock, assemblyOptions, components: soldOut.components,
  }), state);
});

test("recuperación de montaje directo señala cuerpos compatibles y sólo un cambio explícito limpia piezas", () => {
  const { selections } = validExamples.find(({ body_code }) => body_code === tele);
  const state = assemblyState(tele, selections);
  const blockedBridge = options[tele].bridge[1];
  const item = option(state, "bridge", blockedBridge);
  assert.match(item.blockReason, /42 mm/);
  assert.deepEqual(item.currentPart, { category: "body", code: tele });
  assert.equal(item.recovery.category, "body");
  assert.ok(item.recovery.bodyCodes.includes(strat));
  assert.ok(!item.recovery.bodyCodes.includes(tele));
  assert.strictEqual(dispatch(state, { type: "set-selection", category: "bridge", componentCode: blockedBridge }), state);

  const blockedJack = option(state, "jack", "switchcraft-11-oval-plate");
  assert.ok(blockedJack.blockReason);
  assert.deepEqual(blockedJack.currentPart, { category: "body", code: tele });
  assert.ok(blockedJack.recovery.bodyCodes.includes(jazzmaster));

  const next = dispatch(state, { type: "set-body", bodyCode: strat });
  assert.equal(next.bodyCode, strat);
  assert.ok(next.error.categories.includes("bridge"));
  assert.ok(next.error.categories.includes("pickup"));
  for (const [category, code] of Object.entries(next.selections)) {
    assert.equal(code, state.selections[category]);
  }
  assert.equal(next.selections.neck, state.selections.neck);
  assert.equal(next.selections.frets, state.selections.frets);
});

test("la recuperación de cableado identifica la pieza actual y alternativas verificadas en ambas direcciones", () => {
  const stratExample = validExamples.find(({ body_code, selections }) =>
    body_code === strat && selections.electronics === "switchcraft-short-toggle-3-way");
  const currentPickup = assemblyState(strat, stratExample.selections);
  const blockedElectronics = option(currentPickup, "electronics", "oak-grigsby-blade-4-way-series");
  assert.ok(blockedElectronics.blockReason);
  assert.deepEqual(blockedElectronics.currentPart, {
    category: "pickup",
    code: stratExample.selections.pickup,
  });
  assert.equal(blockedElectronics.recovery.category, "pickup");
  assert.ok(blockedElectronics.recovery.optionCodes.includes("shr1n-sp901"));

  const oakExample = validExamples.find(({ body_code, selections }) =>
    body_code === strat && selections.electronics === "oak-grigsby-blade-4-way-series");
  const currentElectronics = assemblyState(strat, oakExample.selections);
  const blockedPickup = option(currentElectronics, "pickup", "ssl1-sp901");
  assert.ok(blockedPickup.blockReason);
  assert.deepEqual(blockedPickup.currentPart, {
    category: "electronics",
    code: oakExample.selections.electronics,
  });
  assert.equal(blockedPickup.recovery.category, "electronics");
  assert.ok(blockedPickup.recovery.optionCodes.includes("switchcraft-short-toggle-3-way"));
});

test("cada candidato tiene geometría propia, recorte y coordenadas compartidas", async () => {
  const manifest = await readFile(new URL("../src/features/customizer/assets/customizerAssetManifest.js", import.meta.url), "utf8");
  const drawings = new Map(await Promise.all([...bodies, ...components].map(async ({ code, type = "body" }) => {
    const entry = manifest.match(new RegExp(`"${type}:${code}": "([^"]+\\.svg)"`));
    assert.ok(entry, code);
    const svg = await readFile(new URL(`../src/features/customizer/assets/svg/real/${entry[1]}`, import.meta.url), "utf8");
    assert.match(svg, /viewBox="72\.5 42 44 150"/u);
    assert.match(svg, /<view id="thumbnail" viewBox="[^"]+"\/>/u);
    assert.doesNotMatch(svg, /<linearGradient|<radialGradient|<filter|fill="(?!none")/u);
    const geometry = svg.match(/<(?:path|rect|circle|ellipse|line)\b[^>]+\/>/gu)
      .map((shape) => shape.replace(/\s(?:fill|stroke(?:-width)?|data-[\w-]+)="[^"]*"/gu, ""));
    if (["frets", "electronics", "potentiometer", "jack"].includes(type)) {
      assert.match(svg, /<view id="detail" viewBox="[^"]+"\/>/u);
    }
    return [code, geometry.join("")];
  })));
  assert.equal(new Set(drawings.values()).size, drawings.size);
});
