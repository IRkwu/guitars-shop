import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatPrice } from "../../../utils/common.js";
import { resolveCustomizerAsset } from "../assets/customizerAssetManifest.js";
import useOptionTrayLayout from "../hooks/useOptionTrayLayout.js";
import {
  calculateOptionPageCapacity,
  getOptionGridFillLayout,
} from "../model/optionPageCapacity.js";
import CustomizerCompatibilityDialog from "./CustomizerCompatibilityDialog.jsx";
import styles from "./CustomizerPartTray.module.css";

const EMPTY_STAGES = Object.freeze([]);
const EMPTY_OPTIONS = Object.freeze([]);
const COMPATIBILITY_DIALOG_ID = "customizer-compatibility-dialog";

const toIdPart = (value) =>
  String(value ?? "option")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");

const getCustomizerPanelId = (stageId) =>
  `customizer-panel-${toIdPart(stageId)}`;

const getCustomizerTabId = (stageId) =>
  `customizer-tab-${toIdPart(stageId)}`;

const toOptionId = (category, code) =>
  `customizer-option-${toIdPart(category)}-${toIdPart(code)}`;

const toCompatibilityTriggerId = (category, code) =>
  `${toOptionId(category, code)}-reason-trigger`;

const formatContribution = (priceClp) =>
  Number.isSafeInteger(priceClp) && priceClp >= 0
    ? formatPrice(priceClp)
    : "Precio pendiente";

const getAvailability = (item) => {
  if (item?.isActive === false) {
    return { label: "No disponible", unavailable: true };
  }
  if (Number.isSafeInteger(item?.stockAvailable) && item.stockAvailable <= 0) {
    return { label: "Agotado", unavailable: true };
  }
  if (Number.isSafeInteger(item?.stockAvailable)) {
    return { label: "Disponible", unavailable: false };
  }
  return { label: "Disponibilidad por confirmar", unavailable: false };
};

function OptionCard({
  category,
  item,
  selected,
  disabled,
  onSelect,
  compatibilityDialogId,
  reasonOpen,
  onToggleReason,
  onReveal,
  onBlur,
  cardRef,
}) {
  const code = item.code;
  const inputId = toOptionId(category, code);
  const availability = getAvailability(item);
  const optionDisabled = disabled || availability.unavailable || Boolean(item.blockReason);
  const name = item.name || "Opción del catálogo";
  const price = formatContribution(item.priceClp);
  const asset = resolveCustomizerAsset(category, code);
  const miniature = asset.thumbnailUrl ?? item.imageUrl ?? asset.url;
  const reasonId = `${inputId}-reason`;
  const reasonTriggerId = toCompatibilityTriggerId(category, code);

  return (
    <div
      ref={cardRef}
      className={styles.choice}
      data-disabled={optionDisabled ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
    >
      <label className={styles.choiceLabel} htmlFor={inputId}>
        <input
          id={inputId}
          className={styles.radio}
          type="radio"
          name={`customizer-options-${toIdPart(category)}`}
          value={code}
          checked={selected}
          disabled={optionDisabled}
          aria-label={`${name}, ${price}${optionDisabled ? "" : `, ${availability.label}`}`}
          aria-describedby={availability.unavailable || item.blockReason ? reasonId : undefined}
          onFocus={(event) => {
            onReveal?.();
            event.currentTarget.closest("label")?.scrollIntoView({ block: "nearest", inline: "nearest" });
          }}
          onBlur={(event) => {
            if (event.relatedTarget) onBlur?.();
          }}
          onChange={() => onSelect(code)}
        />
        <span className={styles.artArea} aria-hidden="true">
          {miniature ? (
            <img className={styles.miniature} src={miniature} alt="" />
          ) : (
            <span className={styles.artMark}>◇</span>
          )}
        </span>
        <span className={styles.choiceName} aria-hidden="true">{name}</span>
        <span className={styles.choicePrice} aria-hidden="true">{price}</span>
        {availability.unavailable || item.blockReason ? (
          <span className={styles.unavailable} id={reasonId}>
            {item.blockReason ? <span>Incompatible</span> : null}
            {availability.unavailable ? <span>{availability.label}</span> : null}
          </span>
        ) : null}
        {selected ? (
          <span className={styles.selectionBadge} aria-hidden="true">✓</span>
        ) : null}
      </label>
      {item.blockReason ? (
        <button
          type="button"
          id={reasonTriggerId}
          className={styles.reasonToggle}
          aria-controls={reasonOpen ? compatibilityDialogId : undefined}
          aria-haspopup="dialog"
          aria-expanded={reasonOpen}
          aria-label={`Ver motivo de incompatibilidad para ${name}`}
          disabled={disabled}
          onFocus={() => onReveal?.()}
          onBlur={onBlur}
          onClick={() => onToggleReason(category, code)}
        >
          Ver motivo
        </button>
      ) : null}
    </div>
  );
}

function EmptyChoice({
  category,
  selected,
  disabled,
  onClear,
  onReveal,
  onBlur,
  cardRef,
}) {
  const inputId = toOptionId(category, "none");

  return (
    <label
      ref={cardRef}
      className={styles.choice}
      data-disabled={disabled ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
      htmlFor={inputId}
    >
      <input
        id={inputId}
        className={styles.radio}
        type="radio"
        name={`customizer-options-${toIdPart(category)}`}
        value=""
        checked={selected}
        disabled={disabled}
        aria-label="Sin componente, sin costo adicional"
        onFocus={(event) => {
          onReveal?.();
          event.currentTarget
            .closest("label")
            ?.scrollIntoView({ block: "nearest", inline: "nearest" });
        }}
        onBlur={(event) => {
          if (event.relatedTarget) onBlur?.();
        }}
        onChange={onClear}
      />
      <span className={styles.artArea} aria-hidden="true">
        <span className={styles.artMark}>—</span>
      </span>
      <span className={styles.choiceName} aria-hidden="true">Sin componente</span>
      <span className={styles.choicePrice} aria-hidden="true">
        Sin costo adicional
      </span>
      {selected ? (
        <span className={styles.selectionBadge} aria-hidden="true">✓</span>
      ) : null}
    </label>
  );
}

function OptionSizingProbes({ choices, probeRef }) {
  return (
    <div ref={probeRef} className={styles.sizingProbes} aria-hidden="true">
      {["natural", "compact"].flatMap((density) => choices.map((choice) => {
        const isNone = choice.kind === "none";
        const name = isNone ? "Sin componente" : choice.item?.name || "Opción del catálogo";
        const price = isNone ? "Sin costo adicional" : formatContribution(choice.item?.priceClp);
        const availability = isNone ? null : getAvailability(choice.item);
        return (
          <div
            key={`${density}:${isNone ? "none" : choice.code}`}
            className={`${styles.choice} ${styles.choiceProbe} ${density === "compact" ? styles.compactChoice : ""}`}
            data-option-sizing-card=""
            data-sizing-density={density}
          >
            <div className={styles.choiceLabel}>
              <span className={styles.artArea}><span className={styles.artMark}>◇</span></span>
              <span className={styles.choiceName}>{name}</span>
              <span className={styles.choicePrice}>{price}</span>
              {availability?.unavailable || choice.item?.blockReason ? (
                <span className={styles.unavailable}>
                  {choice.item?.blockReason ? <span>Incompatible</span> : null}
                  {availability?.unavailable ? <span>{availability.label}</span> : null}
                </span>
              ) : null}
            </div>
            {choice.item?.blockReason ? (
              <span className={styles.reasonToggle}>Ver motivo</span>
            ) : null}
          </div>
        );
      }))}
    </div>
  );
}

const getEmptyMessage = ({
  activeModel,
  bodyCode,
  catalogStatus,
}) => {
  if (catalogStatus === "error") {
    return "No se pudieron cargar las opciones. Reintenta el catálogo para continuar.";
  }
  if (!bodyCode && activeModel?.category !== "body") {
    return "Selecciona un cuerpo para ver opciones compatibles.";
  }
  if (activeModel?.category === "body") {
    return "No hay cuerpos disponibles actualmente.";
  }
  return "No hay opciones compatibles disponibles para esta etapa.";
};

export default function CustomizerPartTray({
  stageModels,
  activeStage,
  bodyCode,
  selections,
  catalogStatus,
  onRetryCatalog,
  disabled = false,
  onSelectPart,
  onRecoverOption,
  assemblyNotice,
  onClearSelection,
  onNextStage,
}) {
  const safeStages = Array.isArray(stageModels) ? stageModels : EMPTY_STAGES;
  const activeModel = safeStages.find(
    (stage) => stage?.category === activeStage,
  );
  const activeCategory = activeModel?.category ?? activeStage ?? "empty";
  const panelId = getCustomizerPanelId(activeCategory);
  const tabId = getCustomizerTabId(activeCategory);
  const options = Array.isArray(activeModel?.options)
    ? activeModel.options
    : EMPTY_OPTIONS;
  const isBodyStage = activeModel?.category === "body";
  const bodyUnavailable =
    catalogStatus === "success" && isBodyStage && activeModel.state === "incompatible";
  const selectedCode = isBodyStage
    ? bodyCode
    : selections?.[activeModel?.category] ?? null;
  const isOptional = activeModel?.requirement === "optional";
  const choices = useMemo(() => [
    ...(isOptional ? [{ kind: "none", code: null }] : []),
    ...options.map((item) => ({ kind: "part", code: item.code, item })),
  ], [isOptional, options]);
  const measurementKey = JSON.stringify(choices.map(choice => [
    choice.kind,
    choice.code,
    choice.item?.name,
    choice.item?.priceClp,
    choice.item?.isActive,
    choice.item?.stockAvailable,
    Boolean(choice.item?.blockReason),
  ]));
  const layout = useOptionTrayLayout(measurementKey);
  const usesStrip = layout.optionMode === "strip";
  const { optionStripRef } = layout;
  const [pageAnchor, setPageAnchor] = useState({ stageId: null, index: 0 });
  const [openReason, setOpenReason] = useState(null);
  const panelRef = useRef(null);
  const lastTriggerIdRef = useRef(null);
  const focusAfterCloseRef = useRef(null);
  const phoneStripRef = useRef(null);
  const setPhoneStripRef = useCallback((node) => {
    phoneStripRef.current = node;
    optionStripRef(node);
  }, [optionStripRef]);
  const phoneGroupRefs = useRef([]);
  const cardRefs = useRef([]);
  const focusedChoiceRef = useRef(null);
  useEffect(() => {
    const clearFocusedChoice = () => {
      focusedChoiceRef.current = null;
    };
    window.addEventListener("blur", clearFocusedChoice);
    return () => window.removeEventListener("blur", clearFocusedChoice);
  }, []);
  const [visibleGroupIndex, setVisibleGroupIndex] = useState(0);
  const lastActiveCategoryRef = useRef(activeCategory);
  const choiceSignature = choices
    .map((choice) => `${choice.kind}:${choice.code ?? ""}`)
    .join("\u001f");
  useLayoutEffect(() => {
    if (lastActiveCategoryRef.current === activeCategory) return;
    lastActiveCategoryRef.current = activeCategory;
    setPageAnchor({ stageId: null, index: 0 });
  }, [activeCategory]);
  const capacity = calculateOptionPageCapacity({
    ...layout,
    choiceCount: choices.length,
    maxRows: usesStrip ? 2 : Number.POSITIVE_INFINITY,
  });
  const hasMeasuredLayout = layout.width > 0
    && layout.height > 0
    && layout.cardHeight > 1;
  const phoneGroupCount = hasMeasuredLayout ? capacity.pageCount : 1;
  const phoneGroups = useMemo(() => (
    Array.from({ length: phoneGroupCount }, (_, index) => (
      choices.slice(index * capacity.pageSize, (index + 1) * capacity.pageSize)
    ))
  ), [choices, capacity.pageSize, phoneGroupCount]);
  const phoneGroupRows = (index) => Math.max(
    1,
    Math.ceil((phoneGroups[index]?.length || 0) / capacity.columns),
  );
  const clampedVisibleGroupIndex = Math.min(
    visibleGroupIndex,
    Math.max(phoneGroupCount - 1, 0),
  );
  const [visibleStripRows, setVisibleStripRows] = useState(1);
  const getPhoneGroupBlockSize = (rows) => (
    rows * layout.cardHeight
      + Math.max(0, rows - 1) * layout.gap
      + layout.gap * 2
  );
  const selectedIndex = choices.findIndex((choice) => choice.code === selectedCode);
  const focusedNavigationRef = useRef(null);
  const handleNavigationFocus = (direction) => {
    focusedChoiceRef.current = null;
    focusedNavigationRef.current = direction;
  };
  const handleNavigationBlur = () => {
    window.queueMicrotask(() => {
      if (!document.activeElement?.matches?.("[data-customizer-option-navigation]")) {
        focusedNavigationRef.current = null;
      }
    });
  };
  const lastPhoneContextRef = useRef({
    activeCategory,
    choiceSignature,
    catalogStatus,
    pageSize: capacity.pageSize,
    columns: capacity.columns,
    rows: capacity.rows,
    groupCount: phoneGroupCount,
    selectedIndex,
    usesStrip,
  });
  const syncVisibleGroup = useCallback(() => {
    const scroller = phoneStripRef.current;
    if (!usesStrip || !scroller) return;
    const bounds = scroller.getBoundingClientRect();
    const stripStyle = getComputedStyle(scroller);
    const left = bounds.left + scroller.clientLeft
      + (parseFloat(stripStyle.paddingInlineStart) || 0);
    const right = bounds.left + scroller.clientLeft + scroller.clientWidth
      - (parseFloat(stripStyle.paddingInlineEnd) || 0);
    const groups = phoneGroupRefs.current.slice(0, phoneGroupCount)
      .map((group, index) => {
        if (!group) return null;
        const rect = group.getBoundingClientRect();
        return {
          index,
          visibleWidth: Math.max(0, Math.min(rect.right, right) - Math.max(rect.left, left)),
          rows: Math.max(1, Math.ceil((phoneGroups[index]?.length || 0) / capacity.columns)),
        };
      }).filter(Boolean);
    const mostVisible = groups.reduce((best, group) => (
      group.visibleWidth > best.visibleWidth ? group : best
    ), { index: clampedVisibleGroupIndex, visibleWidth: 0 });
    const maxLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const nextIndex = maxLeft <= 1 || scroller.scrollLeft <= 1
      ? 0
      : scroller.scrollLeft >= maxLeft - 1
        ? Math.max(0, phoneGroupCount - 1)
        : mostVisible.index;
    const rows = groups.reduce((maximum, group) => (
      group.visibleWidth > 1 ? Math.max(maximum, group.rows) : maximum
    ), 1);
    setVisibleGroupIndex(current => current === nextIndex ? current : nextIndex);
    setVisibleStripRows(current => current === rows ? current : rows);
  }, [usesStrip, phoneGroupCount, phoneGroups, capacity.columns, clampedVisibleGroupIndex]);

  const scrollToGroup = useCallback((groupIndex, requestedBehavior) => {
    const nextIndex = Math.min(
      Math.max(groupIndex, 0),
      Math.max(phoneGroupCount - 1, 0),
    );
    const group = phoneGroupRefs.current[nextIndex];
    const scroller = phoneStripRef.current;
    if (!group || !scroller) {
      setVisibleGroupIndex(nextIndex);
      return;
    }

    const prefersReducedMotion = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const scrollport = scroller.getBoundingClientRect();
    const groupBounds = group.getBoundingClientRect();
    const paddingStart = parseFloat(
      getComputedStyle(scroller).paddingInlineStart,
    ) || 0;
    const maxScrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const requestedLeft = scroller.scrollLeft + groupBounds.left
      - (scrollport.left + scroller.clientLeft + paddingStart);
    scroller.scrollTo({
      left: Math.min(maxScrollLeft, Math.max(0, requestedLeft)),
      behavior: requestedBehavior
        || (prefersReducedMotion ? "auto" : "smooth"),
    });
    setVisibleGroupIndex(nextIndex);
  }, [phoneGroupCount]);

  useLayoutEffect(() => {
    const previous = lastPhoneContextRef.current;
    const contextChanged = previous.activeCategory !== activeCategory
      || previous.choiceSignature !== choiceSignature
      || previous.catalogStatus !== catalogStatus;
    const modeChanged = previous.usesStrip !== usesStrip;
    const capacityChanged = previous.pageSize !== capacity.pageSize
      || previous.columns !== capacity.columns
      || previous.rows !== capacity.rows
      || previous.groupCount !== phoneGroupCount
      || modeChanged;
    const selectionChanged = previous.selectedIndex !== selectedIndex;
    lastPhoneContextRef.current = {
      activeCategory,
      choiceSignature,
      catalogStatus,
      pageSize: capacity.pageSize,
      columns: capacity.columns,
      rows: capacity.rows,
      groupCount: phoneGroupCount,
      selectedIndex,
      usesStrip,
    };

    if (!contextChanged && !capacityChanged && !selectionChanged) return;

    const selectedGroupIndex = selectedIndex >= 0
      ? Math.floor(selectedIndex / capacity.pageSize)
      : clampedVisibleGroupIndex;
    const nextGroupIndex = Math.min(
      selectedGroupIndex,
      Math.max(phoneGroupCount - 1, 0),
    );
    setVisibleGroupIndex(nextGroupIndex);
    if (usesStrip) scrollToGroup(nextGroupIndex, "auto");

    if (capacityChanged) {
      const focusedNavigation = focusedNavigationRef.current;
      const activeElement = document.activeElement;
      const focusWasLostToLayout = activeElement === document.body
        || activeElement === document.documentElement;
      const navigationHasFocus = activeElement?.matches?.(
        "[data-customizer-option-navigation]",
      ) && panelRef.current?.contains(activeElement);
      const documentHasFocus = typeof document.hasFocus !== "function"
        || document.hasFocus();
      if (
        focusedNavigation
        && documentHasFocus
        && focusWasLostToLayout
      ) {
        const equivalentControl = panelRef.current?.querySelector(
          `[data-customizer-option-navigation="${focusedNavigation}"]`,
        );
        focusedNavigationRef.current = null;
        (equivalentControl || panelRef.current)?.focus({ preventScroll: true });
      } else if (!navigationHasFocus || !documentHasFocus) {
        focusedNavigationRef.current = null;
      }
    }

    const focusedKey = focusedChoiceRef.current;
    if (!capacityChanged || !focusedKey) return;
    const focusedIndex = choices.findIndex((choice) => (
      focusedKey === "none"
        ? choice.kind === "none"
        : choice.code === focusedKey
    ));
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
    const activeElement = document.activeElement;
    const activeChoiceKey = activeElement?.matches?.('input[type="radio"]')
      && activeElement.closest("[data-customizer-option-panel]")
      ? (activeElement.value || "none")
      : null;
    const focusWasLostToLayout = activeElement === document.body
      || activeElement === document.documentElement;
    if (
      focusedIndex < 0
      || activeChoiceKey === focusedKey
      || !focusWasLostToLayout
    ) return;

    const input = cardRefs.current[focusedIndex]?.querySelector('input[type="radio"]');
    if (!input || input.disabled) return;
    input.focus({ preventScroll: true });
    const focusedGroupIndex = Math.floor(focusedIndex / capacity.pageSize);
    setVisibleGroupIndex(focusedGroupIndex);
    if (usesStrip) scrollToGroup(focusedGroupIndex, "auto");
  }, [
    activeCategory,
    capacity.columns,
    capacity.pageSize,
    capacity.rows,
    catalogStatus,
    choiceSignature,
    choices,
    clampedVisibleGroupIndex,
    usesStrip,
    phoneGroupCount,
    scrollToGroup,
    selectedIndex,
  ]);

  useLayoutEffect(() => {
    syncVisibleGroup();
  }, [syncVisibleGroup, layout.width, layout.cardHeight, layout.gap]);

  const focusedChoiceKey = focusedChoiceRef.current;
  const focusedChoiceIndex = focusedChoiceKey == null
    ? -1
    : choices.findIndex((choice) => (
      focusedChoiceKey === "none"
        ? choice.kind === "none"
        : choice.code === focusedChoiceKey
    ));
  const anchorIndex = !usesStrip && focusedChoiceIndex >= 0
    ? focusedChoiceIndex
    : pageAnchor.stageId === activeCategory
      ? Math.min(pageAnchor.index, Math.max(0, choices.length - 1))
      : Math.max(0, selectedIndex);
  const pageIndex = Math.min(
    capacity.pageCount - 1,
    Math.floor(anchorIndex / capacity.pageSize),
  );
  const isFirstPage = pageIndex === 0;
  const isLastPage = pageIndex + 1 >= capacity.pageCount;
  const displayedChoices = choices.slice(
    pageIndex * capacity.pageSize,
    (pageIndex + 1) * capacity.pageSize,
  );
  const openReasonChoice = openReason?.category === activeCategory
    ? choices.find((choice) => (
        choice.kind === "part"
        && choice.code === openReason.code
        && choice.item?.blockReason
      ))
    : null;
  const activeDialogChoice = openReasonChoice
    ? {
        category: activeCategory,
        item: openReasonChoice.item,
        stageLabel: activeModel?.label || activeCategory,
      }
    : null;
  useEffect(() => {
    if (openReason && (!openReasonChoice || disabled)) setOpenReason(null);
  }, [disabled, openReason, openReasonChoice]);
  const handleToggleReason = (category, code) => {
    if (openReason?.category === category && openReason.code === code) {
      setOpenReason(null);
      return;
    }
    const choice = choices.find((candidate) => candidate.code === code);
    const stageLabel = safeStages.find((stage) => stage.category === category)?.label;
    if (choice?.kind !== "part" || !choice.item?.blockReason || !stageLabel) return;
    const triggerId = toCompatibilityTriggerId(category, code);
    lastTriggerIdRef.current = triggerId;
    setOpenReason({ category, code });
  };
  const closeCompatibilityDialog = () => setOpenReason(null);
  const finishCompatibilityDialog = useCallback(() => {
    const targetId = focusAfterCloseRef.current;
    focusAfterCloseRef.current = null;
    lastTriggerIdRef.current = null;
    if (!targetId) return;
    const target = document.getElementById(targetId);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }, []);
  const recoverCompatibilityOption = () => {
    const choice = activeDialogChoice;
    const recovery = choice?.item?.recovery;
    if (!choice || !recovery) return;
    const targetId = recovery.type === "pair"
      ? toOptionId(choice.category, choice.item.code)
      : getCustomizerTabId(recovery.category);
    focusAfterCloseRef.current = targetId;
    if (!onRecoverOption?.(choice.category, choice.item.code)) {
      focusAfterCloseRef.current = null;
      return;
    }
    setOpenReason(null);
  };
  const nextStageIndex = safeStages.findIndex(
    (stage) => stage?.category === activeStage,
  );
  const nextStage = safeStages
    .slice(nextStageIndex + 1)
    .find((stage) => stage?.isEnabled);
  const isNotApplicable = activeModel?.state === "not-applicable";
  const isLoading = catalogStatus === "loading";

  const revealIndex = (flatIndex) => {
    const groupIndex = Math.floor(flatIndex / capacity.pageSize);
    const nextGroupIndex = Math.min(
      groupIndex,
      Math.max(phoneGroupCount - 1, 0),
    );
    if (usesStrip && hasMeasuredLayout && phoneStripRef.current) {
      phoneStripRef.current.style.blockSize = `${getPhoneGroupBlockSize(
        Math.max(
          1,
          Math.min(capacity.rows, Math.max(visibleStripRows, phoneGroupRows(nextGroupIndex))),
        ),
      )}px`;
    }
    setVisibleGroupIndex(nextGroupIndex);
    if (usesStrip) scrollToGroup(nextGroupIndex, "auto");
  };

  const handleSelect = (code) => {
    if (!activeModel) return;
    onSelectPart?.(activeModel.category, code);
  };

  const handleClear = () => {
    if (!activeModel) return;
    onClearSelection?.(activeModel.category);
  };

  const renderChoice = (choice, flatIndex) => {
    const cardRef = (node) => {
      cardRefs.current[flatIndex] = node;
    };
    const choiceKey = choice.kind === "none" ? "none" : choice.code;
    const onReveal = () => {
      focusedNavigationRef.current = null;
      focusedChoiceRef.current = choiceKey;
      revealIndex(flatIndex);
    };
    const onBlur = () => {
      if (focusedChoiceRef.current === choiceKey) {
        focusedChoiceRef.current = null;
      }
    };

    return choice.kind === "none" ? (
      <EmptyChoice
        key="none"
        category={activeModel.category}
        selected={!selectedCode}
        disabled={disabled}
        onClear={handleClear}
        onReveal={onReveal}
        onBlur={onBlur}
        cardRef={cardRef}
      />
    ) : (
      <OptionCard
        key={choice.code}
        category={activeModel.category}
        item={choice.item}
        selected={selectedCode === choice.code}
        disabled={disabled}
        onSelect={handleSelect}
        compatibilityDialogId={COMPATIBILITY_DIALOG_ID}
        reasonOpen={!disabled && openReason?.category === activeCategory && openReason.code === choice.code}
        onToggleReason={handleToggleReason}
        onReveal={onReveal}
        onBlur={onBlur}
        cardRef={cardRef}
      />
    );
  };

  const optionSizingStyle = hasMeasuredLayout
    ? { "--option-card-height": `${layout.cardHeight}px` }
    : undefined;
  const gridFillLayout = !usesStrip && hasMeasuredLayout
    ? getOptionGridFillLayout({
        height: layout.height,
        cardHeight: layout.cardHeight,
        gap: layout.gap,
        pagerHeight: layout.pagerHeight,
        choiceCount: choices.length,
        capacity,
      })
    : null;
  const gridSizingStyle = gridFillLayout
    ? {
        "--option-grid-row-height": `${gridFillLayout.cardHeight}px`,
        "--option-grid-rows": String(gridFillLayout.rows),
      }
    : undefined;
  const phoneStripStyle = {
    "--option-columns": String(capacity.columns),
    "--option-card-height": hasMeasuredLayout
      ? `${layout.cardHeight}px`
      : "max-content",
  };
  if (hasMeasuredLayout) {
    phoneStripStyle.blockSize = `${getPhoneGroupBlockSize(
      Math.max(1, Math.min(capacity.rows, visibleStripRows)),
    )}px`;
  }

  return (
    <section
      className={styles.tray}
      aria-labelledby={`${panelId}-heading`}
      data-disabled={disabled ? "true" : "false"}
      data-option-mode={layout.optionMode}
      data-card-density={layout.cardDensity}
    >
      <div
        ref={panelRef}
        className={styles.panel}
        data-customizer-option-panel=""
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabId}
        tabIndex={0}
      >
        <div className={styles.heading}>
          <div className={styles.headingText}>
            <p className={styles.eyebrow}>Opciones de la etapa</p>
            <h2 id={`${panelId}-heading`}>
              {activeModel?.label || "Configuración"}
            </h2>
          </div>
          {nextStage ? (
            <button
              className={styles.nextButton}
              type="button"
              disabled={disabled}
              onClick={() => onNextStage?.()}
            >
              Siguiente etapa: {nextStage.label}
            </button>
          ) : null}
        </div>

        {isLoading ? (
          <p className={styles.message} role="status" aria-live="polite">
            Cargando opciones del catálogo…
          </p>
        ) : catalogStatus === "error" ? (
          <div data-catalog-recovery="">
            <p className={styles.message}>
              No se pudieron cargar las opciones. Reintenta el catálogo para continuar.
            </p>
            <button className={styles.nextButton} type="button" onClick={onRetryCatalog}>
              Reintentar catálogo
            </button>
          </div>
        ) : isNotApplicable ? (
          <p className={styles.message} role="status" aria-live="polite">
            No aplica para el cuerpo seleccionado. Esta etapa no tiene opciones
            interactivas.
          </p>
        ) : activeModel ? (
          <fieldset
            className={styles.fieldset}
            aria-describedby={`${panelId}-selection`}
            disabled={disabled}
          >
            <legend>
              {isBodyStage ? "Elige un cuerpo" : "Elige una opción"}
            </legend>

            <p id={`${panelId}-selection`} className="sr-only">
              {selectedCode
                ? `Selección actual: ${choices.find((choice) => choice.code === selectedCode)?.item?.name || selectedCode}.`
                : "Sin componente seleccionado."}
            </p>

            <p className={assemblyNotice ? styles.message : "sr-only"} role="status" aria-live="polite">
              {assemblyNotice}
            </p>

            {isBodyStage && !selectedCode && options.length > 0 ? (
              <p className={styles.message} role="status" aria-live="polite">
                Selecciona un cuerpo para desbloquear las etapas compatibles.
              </p>
            ) : null}

            {bodyUnavailable ? (
              <p className={styles.message} role="status">
                El cuerpo de tu configuración ya no está en el catálogo.{" "}
                {options.some((option) => option.stockAvailable > 0)
                  ? "Elige otro cuerpo para continuar."
                  : "No hay otros cuerpos disponibles."}
              </p>
            ) : null}

            {options.length === 0 && !isOptional && !bodyUnavailable ? (
              <p className={styles.message} role="status" aria-live="polite">
                {getEmptyMessage({ activeModel, bodyCode, catalogStatus })}
              </p>
            ) : null}

            {options.length === 0 && isOptional ? (
              <p className={styles.message} role="status" aria-live="polite">
                No hay opciones compatibles disponibles; puedes continuar sin
                componente.
              </p>
            ) : null}

            {choices.length > 0 ? (
              <>
                <div
                  ref={layout.frameRef}
                  className={styles.choiceFrame}
                  style={optionSizingStyle}
                >
                  <OptionSizingProbes
                    choices={choices}
                    probeRef={layout.cardProbeRef}
                  />
                  <div
                    ref={layout.pagerProbeRef}
                    className={`${styles.pageControls} ${styles.pagerProbe}`}
                    aria-hidden="true"
                  >
                    <span className={styles.pageControlButton}>Anterior página</span>
                    <span className={styles.pageControlStatus}>
                      Página {pageIndex + 1} de {capacity.pageCount}
                    </span>
                    <span className={styles.pageControlButton}>
                      Página siguiente
                    </span>
                  </div>
                  {usesStrip && phoneGroupCount > 1 ? (
                    <div
                      className={styles.phoneControls}
                      role="group"
                      aria-label="Navegación de opciones"
                    >
                      <button
                        className={styles.phoneControlButton}
                        type="button"
                        aria-label="Grupo anterior"
                        data-customizer-option-navigation="previous"
                        aria-disabled={clampedVisibleGroupIndex === 0}
                        onFocus={() => handleNavigationFocus("previous")}
                        onBlur={handleNavigationBlur}
                        onClick={() => {
                          if (clampedVisibleGroupIndex > 0) {
                            scrollToGroup(clampedVisibleGroupIndex - 1);
                          }
                        }}
                      >
                        <span aria-hidden="true">‹</span>
                      </button>
                      <span
                        className={styles.phoneControlStatus}
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                      >
                        Grupo {clampedVisibleGroupIndex + 1} de {phoneGroupCount}
                      </span>
                      <button
                        className={styles.phoneControlButton}
                        type="button"
                        aria-label="Grupo siguiente"
                        data-customizer-option-navigation="next"
                        aria-disabled={clampedVisibleGroupIndex >= phoneGroupCount - 1}
                        onFocus={() => handleNavigationFocus("next")}
                        onBlur={handleNavigationBlur}
                        onClick={() => {
                          if (clampedVisibleGroupIndex < phoneGroupCount - 1) {
                            scrollToGroup(clampedVisibleGroupIndex + 1);
                          }
                        }}
                      >
                        <span aria-hidden="true">›</span>
                      </button>
                    </div>
                  ) : null}
                  {usesStrip ? (
                    <div
                      className={styles.phoneStrip}
                      data-customizer-option-strip=""
                      ref={setPhoneStripRef}
                      style={phoneStripStyle}
                      onScroll={syncVisibleGroup}
                    >
                      {phoneGroups.map((group, groupIndex) => (
                        <div
                          className={styles.phoneGroup}
                          key={groupIndex}
                          style={{
                            "--option-group-columns": String(
                              Math.max(1, Math.min(capacity.columns, group.length)),
                            ),
                          }}
                          ref={(node) => {
                            phoneGroupRefs.current[groupIndex] = node;
                          }}
                        >
                          {group.map((choice, localIndex) => renderChoice(
                            choice,
                            groupIndex * capacity.pageSize + localIndex,
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      className={styles.choiceGrid}
                      data-vertical-fill={gridFillLayout?.fills ? "true" : "false"}
                      style={gridSizingStyle}
                    >
                      {displayedChoices.map((choice, localIndex) => renderChoice(
                        choice,
                        pageIndex * capacity.pageSize + localIndex,
                      ))}
                    </div>
                  )}
                  {!usesStrip && capacity.needsPager ? (
                    <nav
                      className={styles.pageControls}
                      aria-label="Páginas de componentes"
                    >
                      <button
                        className={styles.pageControlButton}
                        type="button"
                        data-customizer-option-navigation="previous"
                        aria-disabled={isFirstPage}
                        onFocus={() => handleNavigationFocus("previous")}
                        onBlur={handleNavigationBlur}
                        onClick={() => {
                          if (isFirstPage) return;
                          setPageAnchor({
                            stageId: activeCategory,
                            index: (pageIndex - 1) * capacity.pageSize,
                          });
                        }}
                      >
                        Anterior página
                      </button>
                      <span
                        className={styles.pageControlStatus}
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                      >
                        Página {pageIndex + 1} de {capacity.pageCount}
                      </span>
                      <button
                        className={styles.pageControlButton}
                        type="button"
                        data-customizer-option-navigation="next"
                        aria-disabled={isLastPage}
                        onFocus={() => handleNavigationFocus("next")}
                        onBlur={handleNavigationBlur}
                        onClick={() => {
                          if (isLastPage) return;
                          setPageAnchor({
                            stageId: activeCategory,
                            index: (pageIndex + 1) * capacity.pageSize,
                          });
                        }}
                      >
                        Página siguiente
                      </button>
                    </nav>
                  ) : null}
                </div>
              </>
            ) : null}
          </fieldset>
        ) : (
          <p className={styles.message} role="status" aria-live="polite">
            No hay una etapa activa disponible para configurar.
          </p>
        )}

        {disabled && !isLoading && catalogStatus !== "error" ? (
          <p className={styles.disabledMessage} role="status" aria-live="polite">
            Las opciones están temporalmente bloqueadas mientras se actualiza la
            configuración.
          </p>
        ) : null}
      </div>
      <CustomizerCompatibilityDialog
        open={Boolean(openReasonChoice) && !disabled}
        triggerId={lastTriggerIdRef.current}
        fallbackFocusRef={panelRef}
        stageModels={safeStages}
        requested={activeDialogChoice}
        currentPart={activeDialogChoice?.item?.currentPart}
        blockReason={activeDialogChoice?.item?.blockReason}
        recovery={activeDialogChoice?.item?.recovery}
        disabled={disabled}
        onClose={closeCompatibilityDialog}
        onAfterClose={finishCompatibilityDialog}
        onRecover={recoverCompatibilityOption}
      />
    </section>
  );
}
