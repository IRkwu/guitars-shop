import { useCallback, useEffect, useMemo, useState } from "react";
import { resolveCustomizerAsset } from "../assets/customizerAssetManifest.js";
import CustomizerPriceBadge from "./CustomizerPriceBadge.jsx";
import styles from "./CustomizerCanvas.module.css";

const VIEW_BOX = "72.5 42 44 150";
const VIEW_BOX_X = 72.5;
const VIEW_BOX_Y = 42;
const VIEW_BOX_WIDTH = 44;
const VIEW_BOX_HEIGHT = 150;
const EMPTY_LAYERS = Object.freeze([]);
const TECHNICAL_STAGES = new Set([
  "electronics",
  "potentiometer",
  "jack",
]);
const PREVIEW_STATES = new Set([
  "pending",
  "selected",
  "not-applicable",
  "placeholder",
  "missing",
  "failed",
]);
const PREVIEW_STATE_LABELS = Object.freeze({
  pending: "pendientes",
  selected: "seleccionadas",
  "not-applicable": "no aplicables",
  placeholder: "placeholders",
  missing: "faltantes",
  failed: "fallidas",
});
const GUIDE_GEOMETRY = Object.freeze({
  body: "M 84 140 C 81 143 79 148 80 154 C 80.5 158 83 161 82 166 C 81 171 84 177 89 181 C 92 183 95 183 98 181 C 103 177 106 171 105 166 C 104 161 106.5 158 107 154 C 108 148 106 143 103 140 C 99 137 88 137 84 140 Z",
  centerLine: "M 94 43 V 191",
  bridge: "M 87 159 H 101",
  neck: "M 91.5 141 L 91.5 68 L 96.5 68 L 96.5 141 Z",
  headstock: "M 90.5 68 C 89 64 89.5 59 91.5 55 L 92 48 C 92.5 45 95.5 45 96 48 L 96.5 55 C 98.5 59 99 64 97.5 68 Z",
  technicalWiring: "M 86 151 C 90 148 94 153 98 150 C 101 148 102 153 105 151 M 86 164 C 90 161 94 166 98 163 C 101 161 102 166 105 164",
});

const getLayerCategory = (layer) => {
  if (layer?.category === "body" || layer?.kind === "body") return "body";
  if (typeof layer?.category === "string") return layer.category;
  return null;
};

const getLayerKey = (layer) => {
  const category = getLayerCategory(layer) || "unknown";
  const code = typeof layer?.code === "string" ? layer.code : "unknown";
  return `${category}:${code}`;
};

const getResolvedLayerKey = (layer) => {
  const category = getLayerCategory(layer);
  const code = typeof layer?.code === "string" ? layer.code : "";
  const asset = resolveCustomizerAsset(category, code);
  return asset.key || getLayerKey(layer);
};

const getRequestedState = (layer) => {
  const requested = layer?.previewStatus ?? layer?.state;
  return PREVIEW_STATES.has(requested) ? requested : null;
};

const resolveLayerState = ({ layer, asset, failed, loaded }) => {
  const requestedState = getRequestedState(layer);
  if (requestedState === "not-applicable") return requestedState;
  if (asset.status === "missing") return "missing";
  if (failed) return "failed";
  if (asset.status === "placeholder") return "placeholder";
  return loaded ? "selected" : "pending";
};

const getStateCounts = (layers) =>
  layers.reduce(
    (counts, { state }) => ({
      ...counts,
      [state]: (counts[state] ?? 0) + 1,
    }),
    {},
  );

const getCaption = (layers, mode, catalogStatus) => {
  const counts = getStateCounts(layers);
  const selectedSummary = layers.length
    ? layers
        .map(
          ({ layer, state }) =>
            `${layer.name || layer.code || "capa sin nombre"} (${PREVIEW_STATE_LABELS[state] || state})`,
        )
        .join(", ")
    : "ninguna";
  const pendingCount =
    (counts.pending ?? 0) + (catalogStatus === "loading" ? 1 : 0);

  return `Modo ${mode === "technical" ? "técnico" : "exterior"}. Capas seleccionadas: ${selectedSummary}. Estados: pendientes ${pendingCount}; no aplicables ${counts["not-applicable"] ?? 0}; placeholders ${counts.placeholder ?? 0}; faltantes ${counts.missing ?? 0}; fallidas ${counts.failed ?? 0}.`;
};

function PreviewStateMarker({ layer, state, mode }) {
  return (
    <g
      aria-hidden="true"
      focusable="false"
      className={styles.stateMarker}
      data-preview-layer={getLayerKey(layer)}
      data-preview-status={state}
      data-layer-mode={mode}
    >
      {state === "missing" || state === "failed" ? (
        <path d="M 86 175 L 102 175 M 94 171 V 179" />
      ) : null}
    </g>
  );
}

function PreviewLayer({ entry, onAssetError, onAssetLoad }) {
  const { asset, layer, state } = entry;
  const layerClassName = [
    styles.assetLayer,
    getLayerCategory(layer) === "body" ? styles.bodyLayer : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (state === "placeholder" || state === "not-applicable") {
    return (
      <g
        aria-hidden="true"
        focusable="false"
        className={layerClassName}
        data-preview-layer={getLayerKey(layer)}
        data-preview-status={state}
        data-layer-mode={asset.mode}
      />
    );
  }

  if (state === "missing" || state === "failed") {
    return <PreviewStateMarker layer={layer} state={state} mode={asset.mode} />;
  }

  return (
    <g
      aria-hidden="true"
      focusable="false"
      className={layerClassName}
      data-preview-layer={getLayerKey(layer)}
      data-preview-status={state}
      data-layer-mode={asset.mode}
    >
      <image
        x={VIEW_BOX_X}
        y={VIEW_BOX_Y}
        width={VIEW_BOX_WIDTH}
        height={VIEW_BOX_HEIGHT}
        preserveAspectRatio="xMidYMid meet"
        href={asset.url}
        aria-hidden="true"
        focusable="false"
        onError={() => onAssetError(entry.key)}
        onLoad={() => onAssetLoad(entry.key)}
      />
    </g>
  );
}

export default function CustomizerCanvas({
  layers,
  status: catalogStatus,
  activeStage,
  estimatedPriceClp,
  serverTotalPriceClp,
}) {
  const safeLayers = Array.isArray(layers) ? layers : EMPTY_LAYERS;
  const canvasMode = TECHNICAL_STAGES.has(activeStage) ? "technical" : "exterior";
  const [failedAssetKeys, setFailedAssetKeys] = useState(() => new Set());
  const [loadedAssetKeys, setLoadedAssetKeys] = useState(() => new Set());
  const activeLayerKeys = useMemo(
    () => new Set(safeLayers.map(getResolvedLayerKey)),
    [safeLayers],
  );

  useEffect(() => {
    const pruneInactiveKeys = (current) => {
      const next = new Set(
        [...current].filter((assetKey) => activeLayerKeys.has(assetKey)),
      );
      return next.size === current.size ? current : next;
    };

    setFailedAssetKeys(pruneInactiveKeys);
    setLoadedAssetKeys(pruneInactiveKeys);
  }, [activeLayerKeys]);

  const handleAssetError = useCallback((assetKey) => {
    setFailedAssetKeys((current) => {
      if (current.has(assetKey)) return current;
      const next = new Set(current);
      next.add(assetKey);
      return next;
    });
    setLoadedAssetKeys((current) => {
      if (!current.has(assetKey)) return current;
      const next = new Set(current);
      next.delete(assetKey);
      return next;
    });
  }, []);

  const handleAssetLoad = useCallback((assetKey) => {
    setLoadedAssetKeys((current) => {
      if (current.has(assetKey)) return current;
      const next = new Set(current);
      next.add(assetKey);
      return next;
    });
    setFailedAssetKeys((current) => {
      if (!current.has(assetKey)) return current;
      const next = new Set(current);
      next.delete(assetKey);
      return next;
    });
  }, []);

  const resolvedLayers = useMemo(
    () =>
      safeLayers
        .map((layer, index) => {
          const category = getLayerCategory(layer);
          const code = typeof layer?.code === "string" ? layer.code : "";
          const asset = resolveCustomizerAsset(category, code);
          const key = getResolvedLayerKey(layer);
          return {
            asset,
            key,
            layer,
            state: resolveLayerState({
              asset,
              failed: failedAssetKeys.has(key),
              layer,
              loaded: loadedAssetKeys.has(key),
            }),
            index,
          };
        })
        .sort(
          (left, right) =>
            left.asset.layerOrder - right.asset.layerOrder ||
            left.index - right.index,
        ),
    [failedAssetKeys, loadedAssetKeys, safeLayers],
  );
  const stateCounts = useMemo(
    () => getStateCounts(resolvedLayers),
    [resolvedLayers],
  );
  const loadedCategories = useMemo(
    () =>
      new Set(
        resolvedLayers
          .filter(({ state }) => state === "selected")
          .map(({ layer }) => getLayerCategory(layer))
          .filter(Boolean),
      ),
    [resolvedLayers],
  );
  const detail = resolvedLayers.find(
    ({ asset, state }) =>
      asset.category === activeStage && asset.detailUrl && state !== "not-applicable",
  );
  const hasPendingLayers = (stateCounts.pending ?? 0) > 0;
  const caption = getCaption(resolvedLayers, canvasMode, catalogStatus);
  const hasUnavailableArt =
    (stateCounts.missing ?? 0) + (stateCounts.failed ?? 0) > 0;

  return (
    <section
      className={styles.canvas}
      aria-labelledby="customizer-preview-title"
      data-canvas-mode={canvasMode}
    >
      <div className={styles.heading}>
        <div className={styles.headingCopy}>
          <p className={styles.eyebrow}>Vista previa</p>
          <h2 id="customizer-preview-title">Tu configuración personalizada</h2>
        </div>
        <CustomizerPriceBadge
          compact
          estimatedPriceClp={estimatedPriceClp}
          serverTotalPriceClp={serverTotalPriceClp}
        />
      </div>
      <figure
        className={styles.preview}
        aria-labelledby="customizer-preview-title customizer-preview-caption"
        aria-busy={catalogStatus === "loading" || hasPendingLayers}
      >
        <CustomizerPriceBadge
          estimatedPriceClp={estimatedPriceClp}
          serverTotalPriceClp={serverTotalPriceClp}
        />
        {safeLayers.length === 0 ? (
          <div className={styles.empty} role="status">
            <span className={styles.placeholder} aria-hidden="true">♪</span>
            <p>Elige un cuerpo para comenzar la vista previa.</p>
          </div>
        ) : (
          <div className={styles.previewStack} data-has-detail={detail ? "true" : undefined}>
            <svg
              className={styles.previewSvg}
              xmlns="http://www.w3.org/2000/svg"
              viewBox={VIEW_BOX}
              preserveAspectRatio="xMidYMid meet"
              data-mode={canvasMode}
              aria-hidden="true"
              focusable="false"
            >
              <g
                aria-hidden="true"
                focusable="false"
                className={styles.guide}
                data-guide="exterior"
              >
                {!loadedCategories.has("body") ? (
                  <path
                    className={styles.guideShape}
                    data-guide-segment="body"
                    d={GUIDE_GEOMETRY.body}
                  />
                ) : null}
                {!loadedCategories.has("neck") ? (
                  <path
                    className={styles.guideShape}
                    data-guide-segment="neck"
                    d={GUIDE_GEOMETRY.neck}
                  />
                ) : null}
                {!loadedCategories.has("headstock") ? (
                  <path
                    className={styles.guideShape}
                    data-guide-segment="headstock"
                    d={GUIDE_GEOMETRY.headstock}
                  />
                ) : null}
                <path
                  className={styles.guideDetail}
                  data-guide-segment="centerline"
                  d={GUIDE_GEOMETRY.centerLine}
                />
                {!loadedCategories.has("bridge") ? (
                  <path
                    className={styles.guideDetail}
                    data-guide-segment="bridge"
                    d={GUIDE_GEOMETRY.bridge}
                  />
                ) : null}
              </g>
              <g
                aria-hidden="true"
                focusable="false"
                className={styles.layerStack}
                data-guide="layers"
              >
                {resolvedLayers.map((entry) => (
                  <PreviewLayer
                    key={entry.key + ":" + entry.index}
                    entry={entry}
                    onAssetError={handleAssetError}
                    onAssetLoad={handleAssetLoad}
                  />
                ))}
              </g>
              {canvasMode === "technical" && !loadedCategories.has("electronics") ? (
                <g
                  aria-hidden="true"
                  focusable="false"
                  className={styles.technicalGuide}
                  data-guide="technical"
                >
                  <path
                    className={styles.technicalTrace}
                    data-guide-segment="electronics"
                    d={GUIDE_GEOMETRY.technicalWiring}
                  />
                  <circle className={styles.technicalNode} cx="86" cy="151" r="1.5" />
                  <circle className={styles.technicalNode} cx="105" cy="151" r="1.5" />
                  <circle className={styles.technicalNode} cx="86" cy="164" r="1.5" />
                  <circle className={styles.technicalNode} cx="105" cy="164" r="1.5" />
                </g>
              ) : null}
            </svg>
            {detail?.state === "selected" ? (
              <div className={styles.detail}>
                <span className={styles.detailLabel}>
                  {activeStage === "electronics" ? "Esquema del circuito" :
                    activeStage === "frets" ? "Perfil del traste" : "Detalle de montaje"}
                </span>
                <img
                  src={detail.asset.detailUrl}
                  alt={detail.layer.name}
                  className={styles.detailImage}
                />
              </div>
            ) : null}
          </div>
        )}
        <figcaption
          id="customizer-preview-caption"
          className={styles.caption}
          aria-live="polite"
          aria-atomic="true"
        >
          {caption}
        </figcaption>
      </figure>
      {hasUnavailableArt ? (
        <p
          className={styles.assetWarning}
          data-preview-asset-warning="true"
          role="status"
        >
          Faltan imágenes de algunas piezas; la vista esquemática puede estar incompleta.
        </p>
      ) : null}
      {catalogStatus === "loading" ? (
        <p className={styles.muted} role="status">Cargando datos del catálogo…</p>
      ) : null}
    </section>
  );
}
