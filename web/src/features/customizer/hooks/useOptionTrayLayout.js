import { useCallback, useLayoutEffect, useState } from "react";
import { chooseOptionGridDensity } from "../model/optionPageCapacity.js";

const PHONE_QUERY = "(max-width: 39.99rem)";
const INITIAL_LAYOUT = {
  width: 0,
  height: 0,
  cardMinWidth: 1,
  cardHeight: 1,
  gap: 0,
  pagerHeight: 0,
  cardDensity: "natural",
  optionMode: "strip",
  isPhone: false,
};

const readPixels = (value) => {
  const pixels = Number.parseFloat(value);
  return Number.isFinite(pixels) ? pixels : 0;
};

const getBlockEdges = (style) => (
  readPixels(style.paddingBlockStart)
    + readPixels(style.paddingBlockEnd)
    + readPixels(style.borderBlockStartWidth)
    + readPixels(style.borderBlockEndWidth)
);

const getBoxBlockSize = (style, property) => (
  readPixels(style[property])
    + (style.boxSizing === "border-box" ? 0 : getBlockEdges(style))
);

const getNaturalContentBlockSize = (element) => {
  if (!element) return 0;

  const style = getComputedStyle(element);
  const children = Array.from(element.children);
  const childFootprint = children.reduce((total, child) => {
    const childStyle = getComputedStyle(child);
    return total
      + child.getBoundingClientRect().height
      + readPixels(childStyle.marginBlockStart)
      + readPixels(childStyle.marginBlockEnd);
  }, getBlockEdges(style)
    + readPixels(style.rowGap) * Math.max(0, children.length - 1));
  const contentAndPadding = element.scrollHeight
    + readPixels(style.borderBlockStartWidth)
    + readPixels(style.borderBlockEndWidth);

  return Math.max(
    getBoxBlockSize(style, "minBlockSize"),
    childFootprint,
    contentAndPadding,
  );
};

const getNaturalCanvasMinimum = (canvas, slotFloor) => {
  const section = canvas?.firstElementChild;
  const figure = section?.querySelector(":scope > figure");
  if (!section || !figure) return slotFloor;

  const sectionStyle = getComputedStyle(section);
  const figureStyle = getComputedStyle(figure);
  const figureEdges = getBlockEdges(figureStyle);
  const stack = figure.querySelector(":scope > div > svg")?.parentElement;
  const emptyState = figure.querySelector(":scope > [role='status']");
  const stackMinimum = stack
    ? getBoxBlockSize(getComputedStyle(stack), "blockSize") + figureEdges
    : 0;
  const emptyStateMinimum = emptyState
    ? getNaturalContentBlockSize(emptyState) + figureEdges
    : 0;
  const figureMinimum = Math.max(
    getBoxBlockSize(figureStyle, "minBlockSize"),
    stackMinimum,
    emptyStateMinimum,
  );
  const sectionChildren = Array.from(section.children);
  const sectionMinimum = sectionChildren.reduce((total, child) => {
    const childStyle = getComputedStyle(child);
    const childMinimum = child === figure
      ? figureMinimum
      : getNaturalContentBlockSize(child);
    return total
      + childMinimum
      + readPixels(childStyle.marginBlockStart)
      + readPixels(childStyle.marginBlockEnd);
  }, getBlockEdges(sectionStyle)
    + readPixels(sectionStyle.rowGap) * Math.max(0, sectionChildren.length - 1));

  return Math.max(slotFloor, sectionMinimum);
};

export default function useOptionTrayLayout(measurementKey) {
  const [nodes, setNodes] = useState({
    frame: null,
    card: null,
    phoneStrip: null,
    pager: null,
  });
  const frameRef = useCallback((frame) => {
    setNodes((previous) =>
      previous.frame === frame ? previous : { ...previous, frame },
    );
  }, []);
  const cardProbeRef = useCallback((card) => {
    setNodes((previous) =>
      previous.card === card ? previous : { ...previous, card },
    );
  }, []);
  const optionStripRef = useCallback((phoneStrip) => {
    setNodes((previous) => (
      previous.phoneStrip === phoneStrip
        ? previous
        : { ...previous, phoneStrip }
    ));
  }, []);
  const pagerProbeRef = useCallback((pager) => {
    setNodes((previous) =>
      previous.pager === pager ? previous : { ...previous, pager },
    );
  }, []);
  const [layout, setLayout] = useState(() => ({
    ...INITIAL_LAYOUT,
    isPhone: typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches,
  }));

  useLayoutEffect(() => {
    const { frame, card, pager } = nodes;
    if (!frame || !card || !pager) return undefined;
    const phoneQuery = window.matchMedia(PHONE_QUERY);
    const panel = frame.closest("[data-customizer-option-panel]");
    const sizingCards = Array.from(card.querySelectorAll("[data-option-sizing-card]"));
    const phoneStrip = frame.querySelector("[data-customizer-option-strip]");
    const page = frame.closest("[data-customizer-page]");
    const main = page?.querySelector("main#main-content");
    const workbench = frame.closest("[data-customizer-layout]");
    const tabs = workbench?.querySelector("[data-customizer-tabs]");
    const canvas = workbench?.querySelector("[data-customizer-canvas]");
    const canvasSection = canvas?.firstElementChild;
    const canvasHeading = canvasSection?.firstElementChild;
    const canvasFigure = canvasSection?.querySelector(":scope > figure");
    const previewStack = canvasFigure?.querySelector(":scope > div > svg")?.parentElement;
    const emptyPreview = canvasFigure?.querySelector(":scope > [role='status']");
    const trigger = workbench?.querySelector("[data-customizer-trigger]");
    const observedNodes = [
      page,
      workbench,
      tabs,
      canvas,
      canvasSection,
      canvasHeading,
      canvasFigure,
      previewStack,
      emptyPreview,
      trigger,
      panel,
      frame,
      card,
      ...sizingCards,
      phoneStrip,
      pager,
    ].filter(Boolean);
    let frameId = null;
    let disposed = false;

    const measure = () => {
      frameId = null;
      if (disposed) return;

      const frameStyle = getComputedStyle(frame);
      const optionMode = workbench
        && getComputedStyle(workbench)
          .getPropertyValue("--customizer-option-layout").trim() === "grid"
        ? "grid"
        : "strip";
      const usesStrip = optionMode === "strip";
      const naturalSizingCards = sizingCards.filter(
        (node) => node.dataset.sizingDensity === "natural",
      );
      const compactSizingCards = sizingCards.filter(
        (node) => node.dataset.sizingDensity === "compact",
      );
      const naturalBounds = naturalSizingCards.map((node) => (
        node.getBoundingClientRect()
      ));
      if (
        naturalBounds.length === 0
        || naturalBounds.some((rect) => rect.width <= 0 || rect.height <= 0)
      ) return;
      const cardBounds = {
        width: Math.max(...naturalBounds.map((rect) => rect.width)),
        height: Math.max(...naturalBounds.map((rect) => rect.height)),
      };
      const compactCardHeight = compactSizingCards.length > 0
        ? Math.max(...compactSizingCards.map((node) => (
            node.getBoundingClientRect().height
          )))
        : 0;
      const pagerHeight = pager.getBoundingClientRect().height;
      const gap = parseFloat(frameStyle.columnGap) || 0;
      const stripStyle = phoneStrip ? getComputedStyle(phoneStrip) : null;
      const usableWidth = usesStrip && phoneStrip && stripStyle
        ? Math.max(0, phoneStrip.clientWidth
            - readPixels(stripStyle.paddingInlineStart)
            - readPixels(stripStyle.paddingInlineEnd))
        : frame.clientWidth;
      let measuredHeight = frame.clientHeight;

      if (usesStrip) {
        const fixedPhone = phoneQuery.matches && page && workbench && canvas
          && page.dataset.contentFlowFallback !== "true"
          && getComputedStyle(page).display === "flex";
        const surroundingChrome = panel
          ? Math.max(
              0,
              panel.getBoundingClientRect().height
                - frame.getBoundingClientRect().height,
            )
          : 0;
        const rowGap = workbench
          ? parseFloat(getComputedStyle(workbench).rowGap) || 0
          : 0;
        const previewMinimum = canvas
          ? getNaturalCanvasMinimum(
              canvas,
              readPixels(getComputedStyle(canvas).minBlockSize) || 224,
            )
          : 224;

        measuredHeight = fixedPhone
          ? Math.max(
              cardBounds.height,
              workbench.clientHeight
                - (tabs?.getBoundingClientRect().height || 0)
                - (trigger?.getBoundingClientRect().height || 0)
                - previewMinimum
                - rowGap * 3
                - surroundingChrome,
            )
          : cardBounds.height + pagerHeight + gap;
      }

      const densityLayout = usesStrip
        ? { density: "natural", cardHeight: cardBounds.height }
        : chooseOptionGridDensity({
            width: usableWidth,
            height: measuredHeight,
            cardMinWidth: cardBounds.width,
            naturalCardHeight: cardBounds.height,
            compactCardHeight,
            gap,
            pagerHeight,
            choiceCount: naturalSizingCards.length,
          });

      const next = {
        width: usableWidth,
        height: measuredHeight,
        cardMinWidth: cardBounds.width,
        cardHeight: densityLayout.cardHeight,
        gap,
        pagerHeight,
        cardDensity: densityLayout.density,
        optionMode,
        isPhone: phoneQuery.matches,
      };
      setLayout((previous) =>
        Object.keys(next).every((key) => previous[key] === next[key]) ? previous : next,
      );
    };
    const schedule = () => {
      if (!disposed && frameId === null) {
        frameId = window.requestAnimationFrame(measure);
      }
    };
    const modeObserver = typeof MutationObserver === "function"
      ? new MutationObserver(schedule)
      : null;
    [page, workbench].filter(Boolean).forEach((node) => {
      modeObserver?.observe(node, {
        attributes: true,
        attributeFilter: ["class", "data-content-flow-fallback"],
      });
    });
    if (main) modeObserver?.observe(main, { childList: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observedNodes.forEach((node) => observer?.observe(node));
    phoneQuery.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.fonts?.ready.then(() => {
      if (!disposed) schedule();
    });
    schedule();
    return () => {
      disposed = true;
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      observer?.disconnect();
      modeObserver?.disconnect();
      phoneQuery.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [layout.optionMode, nodes, measurementKey]);

  return { ...layout, frameRef, cardProbeRef, optionStripRef, pagerProbeRef };
}
