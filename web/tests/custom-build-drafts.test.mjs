import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { createSsrLoader } from "./helpers/ssr.mjs";

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const catalogFixture = await readJson("./fixtures/customizer-distinct-options.json");
const validExamples = catalogFixture.valid_examples;
const catalogPayload = Object.fromEntries(Object.entries(catalogFixture).filter(([key]) =>
  key !== "valid_examples" && key !== "negative_examples",
));
const legacyCatalogPayload = await readJson("./fixtures/customizer-catalog-line-art.json");
process.env.VITE_API_BASE_URL ??= "http://127.0.0.1:8000";
const require = createRequire(import.meta.url);
const React = require("react");
const reactInternals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const loader = await createSsrLoader();
after(() => loader.close());

const [api, reducer, selector, draftHook, draftsHook, authContextModule] = await Promise.all([
  loader.load("/src/features/customizer/api/customizerApi.js"),
  loader.load("/src/features/customizer/model/customizerReducer.js"),
  loader.load("/src/features/customizer/model/customizerSelectors.js"),
  loader.load("/src/features/customizer/hooks/useCustomBuildDraft.js"),
  loader.load("/src/features/customizer/hooks/useCustomBuildDrafts.js"),
  loader.load("/src/features/auth/context/AuthContextValue.js"),
]);
const catalog = api.mapCustomizerCatalog(catalogPayload);
const legacyCatalog = api.mapCustomizerCatalog(legacyCatalogPayload);
const originalFetch = globalThis.fetch;
const AuthContext = authContextModule.AuthContext;

const buildPayload = ({
  buildId = 41,
  bodyCode = catalog.bodies[0].code,
  components = {},
  displayName = "Mi borrador",
  totalPrice = 239_990,
  status = "draft",
  revision = 7,
} = {}) => ({
  build_id: buildId,
  body_code: bodyCode,
  components,
  display_name: displayName,
  total_price: totalPrice,
  status,
  revision,
  created_at: "2026-11-15T12:00:00Z",
  updated_at: "2026-11-15T12:30:00Z",
});

const withFetch = async (handler, callback) => {
  globalThis.fetch = handler;
  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const authValue = (id) => ({
  status: "authenticated",
  user: { id },
  isSubmitting: false,
});

class HookRenderer {
  constructor(renderHook, contextValues = new Map()) {
    this.renderHook = renderHook;
    this.contextValues = contextValues;
    this.hooks = [];
    this.hookIndex = 0;
    this.pendingLayoutEffects = [];
    this.pendingEffects = [];
    this.needsRender = false;
    this.value = null;
    this.dispatcher = {
      useContext: (context) => this.contextValues.get(context) ?? context._currentValue,
      useState: (initialValue) => this.useState(initialValue),
      useReducer: (reducer, initialArg, init) => this.useReducer(reducer, initialArg, init),
      useRef: (initialValue) => this.useRef(initialValue),
      useMemo: (create, dependencies) => this.useMemo(create, dependencies),
      useCallback: (callback, dependencies) => this.useMemo(() => callback, dependencies),
      useEffect: (create, dependencies) => this.useEffect(create, dependencies, false),
      useLayoutEffect: (create, dependencies) => this.useEffect(create, dependencies, true),
    };
  }

  getSlot(kind, initialize) {
    const index = this.hookIndex++;
    let slot = this.hooks[index];
    if (!slot) {
      slot = { kind, ...initialize() };
      this.hooks[index] = slot;
    }
    assert.equal(slot.kind, kind, "hook order must remain stable");
    return slot;
  }

  useState(initialValue) {
    const slot = this.getSlot("state", () => ({
      value: typeof initialValue === "function" ? initialValue() : initialValue,
    }));
    if (!slot.setState) {
      slot.setState = (nextValue) => {
        const resolved = typeof nextValue === "function" ? nextValue(slot.value) : nextValue;
        if (!Object.is(slot.value, resolved)) {
          slot.value = resolved;
          this.needsRender = true;
        }
      };
    }
    return [slot.value, slot.setState];
  }

  useReducer(reducer, initialArg, init) {
    const slot = this.getSlot("reducer", () => ({
      value: init ? init(initialArg) : initialArg,
      reducer,
    }));
    slot.reducer = reducer;
    if (!slot.dispatch) {
      slot.dispatch = (action) => {
        const nextValue = slot.reducer(slot.value, action);
        if (!Object.is(slot.value, nextValue)) {
          slot.value = nextValue;
          this.needsRender = true;
        }
      };
    }
    return [slot.value, slot.dispatch];
  }

  useRef(initialValue) {
    const slot = this.getSlot("ref", () => ({ value: { current: initialValue } }));
    return slot.value;
  }

  useMemo(create, dependencies) {
    const slot = this.getSlot("memo", () => ({ value: undefined, dependencies: null }));
    if (!sameDependencies(slot.dependencies, dependencies)) {
      slot.value = create();
      slot.dependencies = dependencies;
    }
    return slot.value;
  }

  useEffect(create, dependencies, isLayout) {
    const slot = this.getSlot(isLayout ? "layout-effect" : "effect", () => ({
      dependencies: null,
      cleanup: null,
      initialized: false,
    }));
    if (!slot.initialized || !sameDependencies(slot.dependencies, dependencies)) {
      (isLayout ? this.pendingLayoutEffects : this.pendingEffects).push({ slot, create, dependencies });
    }
  }

  runEffects(effects) {
    for (const { slot, create, dependencies } of effects) {
      slot.cleanup?.();
      const cleanup = create();
      slot.cleanup = typeof cleanup === "function" ? cleanup : null;
      slot.dependencies = dependencies;
      slot.initialized = true;
    }
  }

  renderOnce() {
    this.hookIndex = 0;
    this.pendingLayoutEffects = [];
    this.pendingEffects = [];
    const previousDispatcher = reactInternals.H;
    reactInternals.H = this.dispatcher;
    try {
      this.value = this.renderHook();
    } finally {
      reactInternals.H = previousDispatcher;
    }
    this.runEffects(this.pendingLayoutEffects);
    this.runEffects(this.pendingEffects);
  }

  flush() {
    let remaining = 25;
    while (this.needsRender && remaining > 0) {
      this.needsRender = false;
      this.renderOnce();
      remaining -= 1;
    }
    assert.ok(remaining > 0, "hook updates must settle");
    return this.value;
  }

  render() {
    this.needsRender = false;
    this.renderOnce();
    return this.flush();
  }

  setContext(context, value) {
    this.contextValues.set(context, value);
    this.needsRender = true;
  }

  unmount() {
    for (const slot of this.hooks) slot?.cleanup?.();
  }
}

const sameDependencies = (left, right) =>
  Array.isArray(left) &&
  Array.isArray(right) &&
  left.length === right.length &&
  left.every((value, index) => Object.is(value, right[index]));

const flushAsync = async (renderer) => {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
    renderer.flush();
  }
  return renderer.value;
};

test("lista borradores con consulta paginada y valida el contrato de respuesta", async () => {
  let requestedUrl;
  await withFetch(async (url) => {
    requestedUrl = new URL(url);
    return jsonResponse({
      items: [buildPayload()],
      page: 2,
      page_size: 12,
      total: 13,
    });
  }, async () => {
    const result = await api.listCustomBuildDrafts({ page: 2, pageSize: 12 });
    assert.equal(result.page, 2);
    assert.equal(result.pageSize, 12);
    assert.equal(result.total, 13);
    assert.equal(result.items[0].buildId, 41);
    assert.equal(result.items[0].displayName, "Mi borrador");
    assert.equal(result.items[0].revision, 7);
    assert.equal(result.items[0].totalPriceClp, 239_990);
  });

  assert.equal(requestedUrl.pathname, "/api/v1/custom-builds");
  assert.equal(requestedUrl.searchParams.get("drafts_only"), "true");
  assert.equal(requestedUrl.searchParams.get("page"), "2");
  assert.equal(requestedUrl.searchParams.get("page_size"), "12");

  await withFetch(async () => jsonResponse({
    items: [buildPayload()],
    page: 1,
    page_size: 24,
    total: 1,
    extra: true,
  }), async () => {
    await assert.rejects(api.listCustomBuildDrafts(), { code: "invalid_response" });
  });

  await withFetch(async () => jsonResponse({
    items: [buildPayload({ status: "ordered" })],
    page: 1,
    page_size: 24,
    total: 1,
  }), async () => {
    await assert.rejects(api.listCustomBuildDrafts(), { code: "invalid_response" });
  });

  await assert.rejects(api.listCustomBuildDrafts({ page: 0 }), { code: "invalid_response" });
  await assert.rejects(api.listCustomBuildDrafts({ pageSize: 101 }), { code: "invalid_response" });
});

test("descarta respuestas de lista o apertura al cambiar el propietario", () => {
  const ownerOne = {
    scopeKey: "authenticated:owner-1:ready",
    ownerId: "owner-1",
    authStatus: "authenticated",
    isSubmitting: false,
  };
  const ownerTwo = {
    ...ownerOne,
    scopeKey: "authenticated:owner-2:ready",
    ownerId: "owner-2",
  };
  const signal = new AbortController().signal;

  assert.equal(draftHook.isCurrentDraftRequest(ownerOne, ownerOne, signal), true);
  assert.equal(draftHook.isCurrentDraftRequest(ownerOne, ownerTwo, signal), false);
  assert.equal(draftsHook.isCurrentDraftListRequest("owner-1:1:24", "owner-2:1:24", signal), false);

  const aborted = new AbortController();
  aborted.abort();
  assert.equal(draftsHook.isCurrentDraftListRequest("owner-1:1:24", "owner-1:1:24", aborted.signal), false);
});

test("la lista real oculta y descarta una respuesta en tránsito al cambiar de cuenta", async () => {
  const requests = [];
  await withFetch((url, options) => {
    const pending = deferred();
    requests.push({ url: new URL(url), signal: options.signal, pending });
    return pending.promise;
  }, async () => {
    const renderer = new HookRenderer(
      () => draftsHook.useCustomBuildDrafts({ enabled: true, pageSize: 3 }),
      new Map([[AuthContext, authValue("owner-1")]]),
    );
    let state = renderer.render();
    assert.equal(state.isLoading, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url.searchParams.get("page_size"), "3");

    renderer.setContext(AuthContext, authValue("owner-2"));
    state = renderer.render();
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests.length, 2);
    assert.deepEqual(state.items, []);
    assert.equal(state.isLoading, true);

    requests[0].pending.resolve(jsonResponse({
      items: [buildPayload({ buildId: 101, displayName: "Cuenta anterior" })],
      page: 1,
      page_size: 3,
      total: 1,
    }));
    await flushAsync(renderer);
    assert.deepEqual(renderer.value.items, []);
    assert.equal(renderer.value.error, null);

    requests[1].pending.resolve(jsonResponse({
      items: [buildPayload({ buildId: 202, displayName: "Cuenta actual" })],
      page: 1,
      page_size: 3,
      total: 1,
    }));
    await flushAsync(renderer);
    assert.deepEqual(renderer.value.items.map(({ buildId }) => buildId), [202]);
    assert.equal(renderer.value.items[0].displayName, "Cuenta actual");
    renderer.unmount();
  });
});

test("openDraft conserva estado ante fallos, reintenta, y actualiza el ID con revisión vigente", async () => {
  const requests = [];
  const neckOptions = catalog.assemblyOptions.optionsByBody[catalog.bodies[0].code].neck;
  const firstNeck = neckOptions[0];
  const secondNeck = neckOptions.find((code) => code !== firstNeck);
  const firstPatch = deferred();
  let successfulPatchBody = null;
  let invalidations = 0;
  let latestRead = 0;
  let patchCount = 0;

  await withFetch((url, options) => {
    const requestUrl = new URL(url);
    const method = options.method ?? "GET";
    const request = { url: requestUrl, method, options };
    requests.push(request);

    if (method === "POST") {
      return Promise.resolve(jsonResponse(buildPayload({
        buildId: 41,
        bodyCode: catalog.bodies[0].code,
        components: {},
        displayName: "Mi guitarra",
        revision: 7,
      })));
    }
    if (method === "GET" && requestUrl.pathname.endsWith("/42")) {
      return Promise.resolve(jsonResponse(buildPayload({ buildId: 42, status: "ordered" })));
    }
    if (method === "GET" && requestUrl.pathname.endsWith("/43")) {
      return Promise.resolve(jsonResponse(buildPayload({ buildId: 43, bodyCode: "missing-body" })));
    }
    if (method === "GET" && requestUrl.pathname.endsWith("/41")) {
      latestRead += 1;
      return Promise.resolve(jsonResponse(buildPayload({
        buildId: 41,
        bodyCode: catalog.bodies[0].code,
        components: latestRead === 1 ? {} : { neck: firstNeck },
        displayName: null,
        revision: latestRead === 1 ? 7 : 8,
      })));
    }
    if (method === "PATCH" && requestUrl.pathname.endsWith("/41")) {
      patchCount += 1;
      if (patchCount === 1) return firstPatch.promise;
      successfulPatchBody = JSON.parse(options.body);
      return Promise.resolve(jsonResponse(buildPayload({
        buildId: 41,
        bodyCode: catalog.bodies[0].code,
        components: { neck: secondNeck },
        displayName: null,
        revision: 9,
      })));
    }
    throw new Error(`Unexpected request: ${method} ${requestUrl.href}`);
  }, async () => {
    const renderer = new HookRenderer(
      () => draftHook.useCustomBuildDraft({
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
        catalogReady: true,
        onSaved: () => { invalidations += 1; },
      }),
      new Map([[AuthContext, authValue("owner-1")]]),
    );
    let draft = renderer.render();
    draft.selectBody(catalog.bodies[0].code);
    draft = renderer.render();

    const createdPromise = draft.save("Mi guitarra");
    const repeatedInitialSave = await draft.save("duplicado");
    assert.equal(repeatedInitialSave.reason, "saving");
    assert.equal(requests.filter(({ method }) => method === "POST").length, 1);
    const created = await createdPromise;
    assert.equal(created.success, true);
    draft = renderer.flush();
    assert.equal(draft.state.draftId, 41);
    assert.equal(draft.state.revision, 7);
    assert.equal(draft.state.displayName, "Mi guitarra");
    assert.equal(draft.isDirty, false);
    assert.equal(invalidations, 1);

    const savedState = {
      bodyCode: draft.state.bodyCode,
      selections: { ...draft.state.selections },
      draftId: draft.state.draftId,
      revision: draft.state.revision,
      displayName: draft.state.displayName,
    };
    const nonDraftResult = await draft.openDraft(42);
    assert.equal(nonDraftResult.success, false);
    assert.equal(nonDraftResult.error.code, "custom_build_not_draft");
    draft = renderer.flush();
    assert.equal(draft.openDraftError.canRetry, true);
    assert.equal(draft.state.bodyCode, savedState.bodyCode);
    assert.deepEqual(draft.state.selections, savedState.selections);
    assert.equal(draft.state.draftId, savedState.draftId);
    assert.equal(draft.state.revision, savedState.revision);
    draft.clearOpenDraftError();
    draft = renderer.render();
    assert.equal(draft.openDraftError, null);

    const unavailableBody = await draft.openDraft(43);
    assert.equal(unavailableBody.success, false);
    assert.equal(unavailableBody.error.message, "El cuerpo de este borrador ya no está disponible");
    draft = renderer.flush();
    assert.equal(draft.state.draftId, savedState.draftId);
    assert.equal(draft.state.displayName, savedState.displayName);

    const opened = await draft.openDraft(41);
    assert.equal(opened.success, true);
    draft = renderer.flush();
    assert.equal(draft.state.draftId, 41);
    assert.equal(draft.state.revision, 7);
    assert.equal(draft.state.displayName, null);
    assert.equal(draft.isDirty, false);

    draft.selectComponent("neck", firstNeck);
    draft = renderer.render();
    assert.equal(draft.isDirty, true);
    const updatePromise = draft.save();
    const repeatedUpdate = await draft.save();
    assert.equal(repeatedUpdate.reason, "saving");
    assert.equal(patchCount, 1);
    assert.equal(JSON.parse(requests.at(-1).options.body).revision, 7);

    firstPatch.resolve(jsonResponse({
      error: { code: "stale_custom_build", message: "Revision obsoleta" },
    }, 409));
    const conflict = await updatePromise;
    assert.equal(conflict.success, false);
    assert.equal(conflict.error.code, "stale_custom_build");
    draft = renderer.flush();
    assert.equal(draft.state.status, "stale");
    assert.equal(draft.state.error.canReload, true);
    assert.equal(draft.state.draftId, 41);
    assert.equal(draft.state.revision, 7);
    assert.equal(invalidations, 1);

    const reloaded = await draft.reloadLatest();
    assert.equal(reloaded.success, true);
    draft = renderer.flush();
    assert.equal(draft.state.draftId, 41);
    assert.equal(draft.state.revision, 8);
    assert.equal(draft.state.selections.neck, firstNeck);

    draft.selectComponent("neck", secondNeck);
    draft = renderer.render();
    const retrySave = await draft.save();
    assert.equal(retrySave.success, true);
    draft = renderer.flush();
    assert.equal(successfulPatchBody.revision, 8);
    assert.equal(requests.at(-1).url.pathname, "/api/v1/custom-builds/41");
    assert.equal(draft.state.draftId, 41);
    assert.equal(draft.state.revision, 9);
    assert.equal(draft.isDirty, false);
    assert.equal(invalidations, 2);
    renderer.unmount();
  });
});

test("openDraft descarta una respuesta que llega después del cambio de cuenta", async () => {
  const pending = deferred();
  let requestSignal;
  await withFetch((url, options) => {
    requestSignal = options.signal;
    return pending.promise;
  }, async () => {
    const renderer = new HookRenderer(
      () => draftHook.useCustomBuildDraft({
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
        catalogReady: true,
      }),
      new Map([[AuthContext, authValue("owner-1")]]),
    );
    let draft = renderer.render();
    draft.selectBody(catalog.bodies[0].code);
    draft = renderer.render();
    const openPromise = draft.openDraft(88);
    draft = renderer.flush();
    assert.equal(draft.isOpeningDraft, true);

    renderer.setContext(AuthContext, authValue("owner-2"));
    draft = renderer.render();
    assert.equal(requestSignal.aborted, true);
    assert.equal(draft.state.bodyCode, null);
    assert.equal(draft.state.draftId, null);
    assert.equal(draft.state.displayName, null);

    pending.resolve(jsonResponse(buildPayload({
      buildId: 88,
      bodyCode: catalog.bodies[0].code,
      components: {},
      displayName: "Privado de owner-1",
    })));
    const staleResult = await openPromise;
    assert.equal(staleResult.success, false);
    assert.equal(staleResult.reason, "stale_operation");
    draft = await flushAsync(renderer);
    assert.equal(draft.state.bodyCode, null);
    assert.deepEqual(draft.state.selections, {});
    assert.equal(draft.state.draftId, null);
    assert.equal(draft.state.displayName, null);
    renderer.unmount();
  });
});

test("openDraft adopta solo el destino más reciente cuando los GET llegan fuera de orden", async () => {
  const pendingById = new Map([
    [101, deferred()],
    [102, deferred()],
  ]);
  const requests = [];

  await withFetch((url, options) => {
    const requestUrl = new URL(url);
    const buildId = Number(requestUrl.pathname.split("/").at(-1));
    const pending = pendingById.get(buildId);
    assert.ok(pending, `unexpected GET for build ${buildId}`);
    requests.push({ buildId, signal: options.signal });
    return pending.promise;
  }, async () => {
    const renderer = new HookRenderer(
      () => draftHook.useCustomBuildDraft({
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
        catalogReady: true,
      }),
      new Map([[AuthContext, authValue("owner-1")]]),
    );

    let draft = renderer.render();
    const firstOpen = draft.openDraft(101);
    draft = renderer.flush();
    assert.equal(draft.isOpeningDraft, true);
    assert.equal(requests[0].buildId, 101);

    const latestOpen = draft.openDraft(102);
    draft = renderer.flush();
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests[1].buildId, 102);

    const latestBody = catalog.bodies[1];
    pendingById.get(102).resolve(jsonResponse(buildPayload({
      buildId: 102,
      bodyCode: latestBody.code,
      displayName: "Destino más reciente",
    })));
    const latestResult = await latestOpen;
    assert.equal(latestResult.success, true);
    draft = await flushAsync(renderer);
    assert.equal(draft.state.draftId, 102);
    assert.equal(draft.state.bodyCode, latestBody.code);
    assert.equal(draft.state.displayName, "Destino más reciente");

    pendingById.get(101).resolve(jsonResponse(buildPayload({
      buildId: 101,
      bodyCode: catalog.bodies[0].code,
      displayName: "Respuesta obsoleta",
    })));
    const staleResult = await firstOpen;
    assert.equal(staleResult.success, false);
    assert.equal(staleResult.reason, "stale_operation");
    draft = await flushAsync(renderer);
    assert.equal(draft.state.draftId, 102);
    assert.equal(draft.state.bodyCode, latestBody.code);
    assert.equal(draft.state.displayName, "Destino más reciente");
    renderer.unmount();
  });
});

test("openDraft rechaza la respuesta si la ruta cambia antes de reconciliar el siguiente destino", async () => {
  const pendingById = new Map([
    [111, deferred()],
    [112, deferred()],
  ]);
  let currentRouteDraftId = 111;

  await withFetch((url) => {
    const requestUrl = new URL(url);
    const buildId = Number(requestUrl.pathname.split("/").at(-1));
    const pending = pendingById.get(buildId);
    assert.ok(pending, `unexpected GET for build ${buildId}`);
    return pending.promise;
  }, async () => {
    const renderer = new HookRenderer(
      () => draftHook.useCustomBuildDraft({
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
        catalogReady: true,
      }),
      new Map([[AuthContext, authValue("owner-1")]]),
    );

    let draft = renderer.render();
    draft.selectBody(catalog.bodies[0].code);
    draft = renderer.render();
    const staleOpen = draft.openDraft(111, {
      isRequestCurrent: () => currentRouteDraftId === 111,
    });
    draft = renderer.flush();
    assert.equal(draft.isOpeningDraft, true);

    currentRouteDraftId = 112;
    pendingById.get(111).resolve(jsonResponse(buildPayload({
      buildId: 111,
      bodyCode: catalog.bodies[1].code,
      displayName: "Destino anterior",
    })));
    const staleResult = await staleOpen;
    assert.equal(staleResult.success, false);
    assert.equal(staleResult.reason, "stale_operation");
    draft = await flushAsync(renderer);
    assert.equal(draft.state.draftId, null);
    assert.equal(draft.state.bodyCode, catalog.bodies[0].code);

    const latestOpen = draft.openDraft(112, {
      isRequestCurrent: () => currentRouteDraftId === 112,
    });
    renderer.flush();
    pendingById.get(112).resolve(jsonResponse(buildPayload({
      buildId: 112,
      bodyCode: catalog.bodies[0].code,
      displayName: "Destino vigente",
    })));
    const latestResult = await latestOpen;
    assert.equal(latestResult.success, true);
    draft = await flushAsync(renderer);
    assert.equal(draft.state.draftId, 112);
    assert.equal(draft.state.displayName, "Destino vigente");
    renderer.unmount();
  });
});

test("preserva una selección anónima al iniciar sesión y limpia el borrador privado al cambiar de cuenta", async () => {
  const storedValues = new Map();
  const storage = {
    getItem: (key) => storedValues.get(key) ?? null,
    setItem: (key, value) => storedValues.set(key, value),
    removeItem: (key) => storedValues.delete(key),
  };
  const previousWindow = globalThis.window;
  globalThis.window = { sessionStorage: storage };
  const key = "guitar-shop:v1:customizer:anonymous";
  const neckCode = catalog.assemblyOptions.optionsByBody[catalog.bodies[0].code].neck[0];

  try {
    await withFetch(async (url) => {
      const requestUrl = new URL(url);
      assert.equal(requestUrl.pathname, "/api/v1/custom-builds/7");
      return jsonResponse(buildPayload({
        buildId: 7,
        bodyCode: catalog.bodies[0].code,
        components: { neck: neckCode },
        displayName: "Privado owner 1",
        revision: 4,
      }));
    }, async () => {
      const anonymousValue = { status: "anonymous", user: null, isSubmitting: false };
      const renderer = new HookRenderer(
        () => draftHook.useCustomBuildDraft({
          bodies: catalog.bodies,
          components: catalog.components,
          assemblyOptions: catalog.assemblyOptions,
          catalogReady: true,
        }),
        new Map([[AuthContext, anonymousValue]]),
      );
      let draft = renderer.render();
      draft.selectBody(catalog.bodies[0].code);
      draft = renderer.render();
      draft.selectComponent("neck", neckCode);
      draft = renderer.render();
      assert.ok(storage.getItem(key));
      assert.equal(draft.state.displayName, null);

      renderer.setContext(AuthContext, authValue("owner-1"));
      draft = renderer.render();
      assert.equal(draft.state.bodyCode, catalog.bodies[0].code);
      assert.equal(draft.state.selections.neck, neckCode);
      assert.equal(draft.state.displayName, null);
      assert.equal(draft.state.draftId, null);
      assert.equal(storage.getItem(key), null);

      const opened = await draft.openDraft(7);
      assert.equal(opened.success, true);
      draft = renderer.flush();
      assert.equal(draft.state.displayName, "Privado owner 1");
      assert.equal(draft.state.draftId, 7);
      assert.equal(storage.getItem(key), null);

      renderer.setContext(AuthContext, authValue("owner-2"));
      draft = renderer.render();
      assert.equal(draft.state.bodyCode, null);
      assert.deepEqual(draft.state.selections, {});
      assert.equal(draft.state.displayName, null);
      assert.equal(draft.state.draftId, null);
      assert.equal(draft.state.revision, null);
      assert.equal(storage.getItem(key), null);
      renderer.unmount();
    });
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("hidrata el nombre y la revisión, y propone cambios para piezas retiradas", () => {
  const example = validExamples.find(({ body_code: code }) =>
    catalog.bodies.some((body) => body.code === code),
  );
  const removedCategory = "bridge";
  const removedCode = example.selections[removedCategory];
  const availableComponents = catalog.components.filter((item) => item.code !== removedCode);
  const build = {
    buildId: 74,
    bodyCode: example.body_code,
    selections: example.selections,
    displayName: "Jazz con puente nuevo",
    totalPriceClp: 275_000,
    status: "draft",
    revision: 12,
  };
  const opened = reducer.customizerReducer(reducer.initialCustomizerState, {
    type: "hydrate-draft",
    build,
    bodies: catalog.bodies,
    components: availableComponents,
    assemblyOptions: catalog.assemblyOptions,
  });

  assert.equal(opened.bodyCode, build.bodyCode);
  assert.equal(opened.displayName, build.displayName);
  assert.equal(opened.draftId, build.buildId);
  assert.equal(opened.revision, build.revision);
  assert.equal(opened.selections[removedCategory], undefined);
  assert.ok(opened.affectedCategories.includes(removedCategory));
  assert.equal(opened.requiresExplicitSave, true);
  assert.equal(reducer.isCustomizerDirty(opened), true);

  const orphanSelections = { ...example.selections };
  delete orphanSelections.neck;
  const orphanDraft = reducer.customizerReducer(reducer.initialCustomizerState, {
    type: "hydrate-draft",
    build: { ...build, selections: orphanSelections },
    bodies: catalog.bodies,
    components: catalog.components,
    assemblyOptions: catalog.assemblyOptions,
  });
  assert.ok(orphanDraft.affectedCategories.includes("headstock"));
  assert.equal(orphanDraft.requiresExplicitSave, true);

  const saved = reducer.customizerReducer(opened, {
    type: "save-success",
    build: { ...build, selections: opened.selections, revision: 13 },
  });
  assert.equal(saved.draftId, build.buildId);
  assert.equal(saved.revision, 13);
  assert.equal(saved.requiresExplicitSave, false);
  assert.equal(reducer.isCustomizerDirty(saved), false);

  const pendingNewConfiguration = reducer.customizerReducer(
    reducer.initialCustomizerState,
    { type: "hydrate-config", bodyCode: build.bodyCode, selections: {} },
  );
  assert.equal(reducer.isCustomizerDirty(pendingNewConfiguration), true);

  const loginTransition = reducer.customizerReducer(opened, {
    type: "scope-reset",
    preserveConfiguration: true,
  });
  assert.equal(loginTransition.bodyCode, opened.bodyCode);
  assert.deepEqual(loginTransition.selections, opened.selections);
  assert.equal(loginTransition.displayName, null);
  assert.equal(loginTransition.draftId, null);
  assert.equal(loginTransition.revision, null);

  const accountTransition = reducer.customizerReducer(opened, {
    type: "scope-reset",
    preserveConfiguration: false,
  });
  assert.equal(accountTransition.bodyCode, null);
  assert.deepEqual(accountTransition.selections, {});
  assert.equal(accountTransition.displayName, null);
  assert.equal(accountTransition.draftId, null);
  assert.equal(accountTransition.revision, null);
});

test("un cuerpo disponible admite guardado parcial en v2, pero no compra", () => {
  const bodyCode = catalog.bodies[0].code;
  const bodyOnly = {
    ...reducer.initialCustomizerState,
    bodyCode,
    selections: Object.freeze({}),
  };

  assert.equal(
    reducer.isSaveConfigurationEligible({
      state: bodyOnly,
      body: selector.selectBody(bodyOnly, catalog.bodies),
      selectedItems: selector.selectSelectedItems(bodyOnly, catalog.components),
      missingRequiredCategories: selector.selectMissingRequiredCategories(bodyOnly, catalog.bodies, catalog.components),
      assemblyOptions: catalog.assemblyOptions,
    }),
    true,
  );
  assert.equal(
    selector.isPurchaseConfigurationValid(bodyOnly, catalog.bodies, catalog.components, catalog.assemblyOptions),
    false,
  );

  const legacyBodyOnly = {
    ...bodyOnly,
    bodyCode: legacyCatalog.bodies[0].code,
  };
  assert.equal(
    reducer.isSaveConfigurationEligible({
      state: legacyBodyOnly,
      body: selector.selectBody(legacyBodyOnly, legacyCatalog.bodies),
      selectedItems: selector.selectSelectedItems(legacyBodyOnly, legacyCatalog.components),
      missingRequiredCategories: selector.selectMissingRequiredCategories(
        legacyBodyOnly,
        legacyCatalog.bodies,
        legacyCatalog.components,
      ),
      assemblyOptions: legacyCatalog.assemblyOptions,
    }),
    false,
  );
});

test("la actualización mantiene ID y revisión optimista y lee la respuesta del servidor", async () => {
  const requests = [];
  await withFetch(async (url, options) => {
    requests.push({ url: new URL(url), options });
    return jsonResponse(requests.length === 1
      ? buildPayload({ buildId: 41, revision: 7, components: {} })
      : buildPayload({
          buildId: 41,
          revision: 8,
          components: { neck: "warmoth-strat-neck" },
        }));
  }, async () => {
    const created = await api.createCustomBuild({
      bodyCode: catalog.bodies[0].code,
      selections: {},
      displayName: "Mi borrador",
    });
    assert.equal(created.buildId, 41);
    assert.equal(created.revision, 7);

    const saved = await api.updateCustomBuild({
      buildId: created.buildId,
      bodyCode: catalog.bodies[0].code,
      selections: { neck: "warmoth-strat-neck" },
      displayName: "Mi borrador editado",
      revision: created.revision,
    });
    assert.equal(saved.buildId, 41);
    assert.equal(saved.revision, 8);
  });

  assert.equal(requests[0].url.pathname, "/api/v1/custom-builds");
  assert.equal(requests[0].options.method, "POST");
  assert.equal(requests[1].url.pathname, "/api/v1/custom-builds/41");
  assert.equal(requests[1].options.method, "PATCH");
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    body_code: catalog.bodies[0].code,
    components: { neck: "warmoth-strat-neck" },
    display_name: "Mi borrador editado",
    revision: 7,
  });
});
