import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSsrLoader } from "./helpers/ssr.mjs";

let loader;

before(async () => {
  loader = await createSsrLoader();
});

after(async () => {
  await loader?.close();
});

test("no confunde ausencia de página con incompatibilidad", async () => {
  const { selectedBodyItems } = await loader.load(
    "/src/features/admin/catalog/model/bodyCompatibility.js"
  );
  const items = selectedBodyItems(
    ["body-a", "body-b"],
    [],
    { "body-a": "Aurora" },
    "neck"
  );

  assert.equal(items.length, 2);
  assert.equal(items[0].name, "Aurora");
  assert.equal(items[1].name, "Nombre no verificado");
  assert.equal(items[0].verified, false);
  assert.match(items[0].status, /Sin verificar/);
  assert.deepEqual(items.map((item) => item.code), ["body-a", "body-b"]);
});

test("etapa ausente e inactivo impiden nuevas adiciones", async () => {
  const { optionCompatibility } = await loader.load(
    "/src/features/admin/catalog/model/bodyCompatibility.js"
  );

  assert.equal(
    optionCompatibility({ isActive: true, stageRequirements: {} }, "neck").compatible,
    false
  );
  assert.equal(
    optionCompatibility({ isActive: false, stageRequirements: { neck: "required" } }, "neck")
      .compatible,
    false
  );
  assert.equal(
    optionCompatibility({ isActive: true, stageRequirements: { neck: "optional" } }, "neck")
      .compatible,
    true
  );
});

test("el wrapper del customizer conserva la salida SVG del icono compartido", async () => {
  const { default: CustomizerStageIcon } = await loader.load(
    "/src/features/customizer/components/CustomizerStageIcon.jsx"
  );
  const { default: GuitarPartIcon } = await loader.load(
    "/src/shared/ui/GuitarPartIcon.jsx"
  );

  for (const category of [
    "body",
    "neck",
    "headstock",
    "frets",
    "pickup",
    "electronics",
    "potentiometer",
    "jack",
    "bridge",
    "unknown",
  ]) {
    const props = { category, className: "customizer-stage-icon" };
    assert.equal(
      renderToStaticMarkup(React.createElement(CustomizerStageIcon, props)),
      renderToStaticMarkup(React.createElement(GuitarPartIcon, props)),
      `Customizer SVG should remain unchanged for ${category}`
    );
  }
});

test("muestra el disparador sin duplicar una lista seleccionada permanente", async () => {
  const { default: BodyCompatibilitySelector } = await loader.load(
    "/src/features/admin/catalog/components/BodyCompatibilitySelector.jsx"
  );
  const html = renderToStaticMarkup(
    React.createElement(BodyCompatibilitySelector, {
      componentType: "neck",
      optionsState: {
        errorMessage: "",
        options: [],
        page: 1,
        pageCount: 1,
        pageSize: 20,
        search: "",
        selectedLabels: { "body-a": "Aurora" },
        status: "ready",
        total: 0,
        onSearchChange() {},
        onPageChange() {},
        retry() {},
      },
      selectedCodes: ["body-a"],
      onSelectionChange() {},
    })
  );

  assert.match(html, /Ver seleccionados \(1\)/);
  assert.doesNotMatch(html, /catalog-body-compatibility__selected(?:\s|")/);
});

test("conserva el límite de 1000 sin impedir retirar una selección existente", async () => {
  const { default: BodyCompatibilitySelector } = await loader.load(
    "/src/features/admin/catalog/components/BodyCompatibilitySelector.jsx"
  );
  const selectedCodes = Array.from({ length: 1000 }, (_, index) => `body-${index}`);
  const html = renderToStaticMarkup(
    React.createElement(BodyCompatibilitySelector, {
      componentType: "neck",
      optionsState: {
        errorMessage: "",
        options: [
          {
            code: "body-0",
            name: "Selected body",
            isActive: true,
            stageRequirements: { neck: "required" },
          },
          {
            code: "body-new",
            name: "New body",
            isActive: true,
            stageRequirements: { neck: "required" },
          },
        ],
        page: 1,
        pageCount: 1,
        pageSize: 20,
        search: "",
        selectedLabels: {},
        status: "ready",
        total: 2,
        onSearchChange() {},
        onPageChange() {},
        retry() {},
      },
      selectedCodes,
      onSelectionChange() {},
    })
  );

  assert.match(html, /Ver seleccionados \(1000\)/);
  const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map(([input]) => input);
  const selectedInput = inputs.find((input) => input.includes('id="catalog-body-option-0"'));
  const newInput = inputs.find((input) => input.includes('id="catalog-body-option-1"'));
  assert.match(selectedInput, /checked=""/);
  assert.doesNotMatch(selectedInput, /disabled/);
  assert.match(newInput, /disabled=""/);
  assert.match(html, /Se alcanzó el máximo de cuerpos compatibles\./);
});

test("SSR mantiene cada opción como etiqueta visual con checkbox nativo y descripción completa", async () => {
  const { default: BodyCompatibilitySelector } = await loader.load(
    "/src/features/admin/catalog/components/BodyCompatibilitySelector.jsx"
  );
  const options = [
    {
      code: "body-maple",
      name: "Maple Body",
      isActive: true,
      stageRequirements: { pickup: "required" },
    },
    {
      code: "body-oak",
      name: "Oak Body",
      isActive: true,
      stageRequirements: { pickup: "required" },
    },
  ];
  const html = renderToStaticMarkup(
    React.createElement(BodyCompatibilitySelector, {
      componentType: "pickup",
      optionsState: {
        errorMessage: "",
        options,
        page: 1,
        pageCount: 1,
        pageSize: 20,
        search: "",
        selectedLabels: {},
        status: "ready",
        total: options.length,
        onSearchChange() {},
        onPageChange() {},
        retry() {},
      },
      selectedCodes: [],
      onSelectionChange() {},
    })
  );
  const labels = [...html.matchAll(/<label\b[^>]*class="catalog-body-compatibility__option"[^>]*>([\s\S]*?)<\/label>/gu)];

  assert.equal(labels.length, 2);
  for (const [, contents] of labels) {
    const id = contents.match(/<input\b[^>]*id="([^"]+)"[^>]*>/u)?.[1];
    const descriptionId = contents.match(/<input\b[^>]*aria-describedby="([^"]+)"[^>]*>/u)?.[1];
    assert.ok(id, "each card must preserve its checkbox id");
    assert.match(contents, /<input\b[^>]*type="checkbox"/u);
    assert.match(contents, /<span class="catalog-body-compatibility__visual" aria-hidden="true">/u);
    assert.match(contents, /class="catalog-body-compatibility__option-copy"/u);
    assert.ok(descriptionId, "each checkbox must retain its descriptive status");
    assert.ok(html.includes(`id="${descriptionId}"`));
    assert.ok(html.includes(`for="${id}"`));
  }
  assert.match(html, /Maple Body/u);
  assert.match(html, /body-maple/u);
  assert.match(html, /Etapa Pastilla requerida\./u);
  assert.match(html, /Oak Body/u);
  assert.match(html, /body-oak/u);
});

test("los estados busy, solo lectura y una incompatibilidad seleccionada preservan las casillas nativas", async () => {
  const { default: BodyCompatibilitySelector } = await loader.load(
    "/src/features/admin/catalog/components/BodyCompatibilitySelector.jsx"
  );
  const option = {
    code: "body-incompatible",
    name: "Cuerpo conservado",
    isActive: true,
    stageRequirements: { neck: "required" },
  };
  const render = (props = {}) =>
    renderToStaticMarkup(
      React.createElement(BodyCompatibilitySelector, {
        componentType: "pickup",
        optionsState: {
          errorMessage: "",
          options: [option],
          page: 1,
          pageCount: 1,
          pageSize: 20,
          search: "",
          selectedLabels: { [option.code]: option.name },
          status: "ready",
          total: 1,
          onSearchChange() {},
          onPageChange() {},
          retry() {},
        },
        selectedCodes: [option.code],
        onSelectionChange() {},
        ...props,
      })
    );
  const enabledHtml = render();
  const selectedInput = enabledHtml.match(/<input\b[^>]*id="catalog-body-option-0"[^>]*>/u)?.[0];

  assert.ok(selectedInput);
  assert.match(selectedInput, /checked=""/u);
  assert.doesNotMatch(selectedInput, /disabled/u, "an existing incompatible selection remains removable");
  assert.match(enabledHtml, /No admite la etapa Pastilla\./u);
  assert.match(render({ busy: true }), /<input\b[^>]*disabled=""/u);
  assert.match(render({ readOnly: true }), /<input\b[^>]*disabled=""/u);
});

test("el modal abierto conserva el aviso para retirar cuerpos no verificados", async () => {
  const { default: SelectedBodiesDialog } = await loader.load(
    "/src/features/admin/catalog/components/SelectedBodiesDialog.jsx"
  );
  const html = renderToStaticMarkup(
    React.createElement(SelectedBodiesDialog, {
      open: true,
      onClose() {},
      triggerRef: { current: null },
      items: [
        {
          code: "body-a",
          name: "Aurora",
          verified: false,
          status: "Sin verificar en los resultados actuales; no se infiere que el cuerpo sea inexistente o inactivo.",
        },
      ],
      blocked: false,
      onRemove() {},
    })
  );

  assert.match(html, /class="[^"]*catalog-body-selected-dialog(?:\s|")/u);
  assert.match(html, /Cuerpos seleccionados \(1\)/);
  assert.match(html, /<svg\b[^>]*class="catalog-body-selected-dialog__icon"/u);
  assert.ok(
    html.indexOf('class="catalog-body-selected-dialog__icon"') <
      html.indexOf('class="catalog-body-selected-dialog__item-copy"'),
    "the body icon should precede the selected body copy"
  );
  assert.match(html, /Sin verificar en los resultados actuales/);
  assert.match(html, /data-verified="false"/u);
  assert.match(html, /Quitar/);
});
