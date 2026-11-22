import { useLayoutEffect, useRef, useState } from "react";
import styles from "./CustomizerStageTabs.module.css";
import CustomizerStageIcon from "./CustomizerStageIcon.jsx";

const EMPTY_STAGES = Object.freeze([]);

const toIdPart = (value) =>
  String(value ?? "stage")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");

const getCustomizerPanelId = (stageId) =>
  `customizer-panel-${toIdPart(stageId)}`;

const getCustomizerTabId = (stageId) =>
  `customizer-tab-${toIdPart(stageId)}`;

function useRenderedTabOrientation(tabListRef) {
  const [orientation, setOrientation] = useState("horizontal");

  useLayoutEffect(() => {
    const tabList = tabListRef.current;
    if (!tabList) return undefined;
    const page = tabList.closest("[data-customizer-page]");
    let disposed = false;
    let frameId = null;

    const measure = () => {
      frameId = null;
      if (disposed) return;
      const style = getComputedStyle(tabList);
      const next = style.display === "flex" && style.flexDirection === "column"
        ? "vertical"
        : "horizontal";
      setOrientation((current) => current === next ? current : next);
    };
    const schedule = () => {
      if (!disposed && frameId === null) {
        frameId = window.requestAnimationFrame(measure);
      }
    };
    const resizeObserver = typeof ResizeObserver === "function"
      ? new ResizeObserver(schedule)
      : null;
    resizeObserver?.observe(tabList);
    if (page) resizeObserver?.observe(page);
    const contentObserver = new MutationObserver(schedule);
    if (page) {
      contentObserver.observe(page, {
        attributes: true,
        attributeFilter: ["class", "style", "data-content-flow-fallback"],
        childList: true,
        subtree: true,
      });
    }
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.fonts?.ready.then(schedule);
    measure();

    return () => {
      disposed = true;
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      contentObserver.disconnect();
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [tabListRef]);

  return orientation;
}

const getStateCopy = (stage) => {
  switch (stage?.state) {
    case "selected":
      return { label: "Completa" };
    case "optional":
      return { label: "Opcional" };
    case "unavailable":
      return { label: "No disponible" };
    case "incompatible":
      return { label: "No compatible" };
    case "not-applicable":
      return { label: "No aplica" };
    case "requires-neck":
      return { label: "Elige primero un mástil" };
    case "pending":
    default:
      return stage?.requirement === "required"
        ? { label: "Pendiente" }
        : { label: "Disponible" };
  }
};

export default function CustomizerStageTabs({
  stageModels,
  activeStage,
  disabled = false,
  onStageChange,
}) {
  const tabListRef = useRef(null);
  const orientation = useRenderedTabOrientation(tabListRef);
  const safeStages = Array.isArray(stageModels) ? stageModels : EMPTY_STAGES;
  const buttonRefs = useRef(new Map());
  const enabledStages = safeStages.filter(
    (stage) => stage?.isEnabled && !disabled,
  );
  const focusableStage =
    enabledStages.find((stage) => stage.category === activeStage) ??
    enabledStages[0] ??
    null;

  const handleKeyDown = (event, category) => {
    const previousKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
    const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    const handledKeys = new Set([previousKey, nextKey, "Home", "End"]);
    if (!handledKeys.has(event.key) || enabledStages.length === 0) return;

    const currentIndex = enabledStages.findIndex(
      (stage) => stage.category === category,
    );
    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
    let targetIndex = safeIndex;

    if (event.key === previousKey) {
      targetIndex = (safeIndex - 1 + enabledStages.length) % enabledStages.length;
    } else if (event.key === nextKey) {
      targetIndex = (safeIndex + 1) % enabledStages.length;
    } else if (event.key === "Home") {
      targetIndex = 0;
    } else if (event.key === "End") {
      targetIndex = enabledStages.length - 1;
    }

    event.preventDefault();
    const targetStage = enabledStages[targetIndex];
    onStageChange?.(targetStage.category);
    const targetNode = buttonRefs.current.get(targetStage.category);
    targetNode?.focus();
    targetNode?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <nav
      className={styles.navigation}
      aria-label="Etapas de configuración"
      data-orientation={orientation}
    >
      <div className={styles.heading}>
        <p className={styles.eyebrow} aria-hidden="true">
          {orientation === "vertical" ? "Etapas" : "Etapas de configuración"}
        </p>
      </div>

      <div
        className={styles.tabList}
        ref={tabListRef}
        role="tablist"
        aria-label="Etapas de configuración"
        aria-orientation={orientation}
      >
        {safeStages.map((stage) => {
          const category = stage?.category ?? "stage";
          const stateCopy = getStateCopy(stage);
          const isEnabled = Boolean(stage?.isEnabled) && !disabled;
          const isCurrent = category === activeStage;
          const visibleLabel =
            orientation === "vertical" && category === "potentiometer"
              ? "Potenc."
              : stage?.label;
          const isFocusable = isEnabled && focusableStage?.category === category;
          const tabId = getCustomizerTabId(category);
          const panelId = getCustomizerPanelId(category);

          return (
            <button
              className={styles.tab}
              data-current={isCurrent ? "true" : "false"}
              data-state={stage?.state ?? "pending"}
              disabled={!isEnabled}
              id={tabId}
              key={category}
              ref={(node) => {
                if (node) buttonRefs.current.set(category, node);
                else buttonRefs.current.delete(category);
              }}
              role="tab"
              aria-controls={panelId}
              aria-disabled={!isEnabled}
              aria-selected={isCurrent}
              aria-label={`${stage?.label || "Etapa de configuración"}, ${isCurrent ? "actual, " : ""}${stateCopy.label}`}
              title={stage?.state === "requires-neck" ? stateCopy.label : undefined}
              tabIndex={isFocusable ? 0 : -1}
              type="button"
              onClick={() => onStageChange?.(category)}
              onKeyDown={(event) => handleKeyDown(event, category)}
            >
              <CustomizerStageIcon category={category} className={styles.icon} />
              <span className={styles.label} aria-hidden="true">{visibleLabel}</span>
              {stage?.state === "optional" ? (
                <span className={styles.optionalBadge} aria-hidden="true">Opc.</span>
              ) : null}
              {stage?.state === "selected" ? (
                <span className={styles.completeBadge} aria-hidden="true">✓</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
