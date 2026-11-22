export function calculateOptionPageCapacity({
  width,
  height,
  cardMinWidth,
  cardHeight,
  gap,
  pagerHeight,
  choiceCount,
  maxRows = Number.POSITIVE_INFINITY,
}) {
  const safeGap = Math.max(0, Number(gap) || 0);
  const safeWidth = Math.max(0, Number(width) || 0);
  const safeHeight = Math.max(0, Number(height) || 0);
  const safeCardWidth = Math.max(1, Number(cardMinWidth) || 1);
  const safeCardHeight = Math.max(1, Number(cardHeight) || 1);
  const safeCount = Math.max(0, Math.floor(Number(choiceCount) || 0));
  const rowLimit = Number.isFinite(maxRows) ? Math.max(1, Math.floor(maxRows)) : Infinity;
  const columns = Math.max(1, Math.floor((safeWidth + safeGap) / (safeCardWidth + safeGap)));
  const fittingRows = (available) => Math.min(rowLimit,
    Math.max(1, Math.floor((available + safeGap) / (safeCardHeight + safeGap))));
  const rowsWithoutPager = fittingRows(safeHeight);
  const needsPager = safeCount > columns * rowsWithoutPager;
  const pagerSpace = needsPager ? Math.max(0, Number(pagerHeight) || 0) + safeGap : 0;
  const rows = fittingRows(Math.max(0, safeHeight - pagerSpace));
  const pageSize = Math.max(1, columns * rows);
  return {
    columns,
    rows,
    pageSize,
    pageCount: Math.max(1, Math.ceil(safeCount / pageSize)),
    needsPager,
  };
}

export function chooseOptionGridDensity({
  width,
  height,
  cardMinWidth,
  naturalCardHeight,
  compactCardHeight,
  gap,
  pagerHeight,
  choiceCount,
}) {
  const base = { width, height, cardMinWidth, gap, pagerHeight, choiceCount };
  const natural = calculateOptionPageCapacity({
    ...base,
    cardHeight: naturalCardHeight,
  });
  const compact = calculateOptionPageCapacity({
    ...base,
    cardHeight: compactCardHeight,
  });
  const canImprove = Number.isFinite(compactCardHeight)
    && compactCardHeight > 0
    && compactCardHeight < naturalCardHeight
    && natural.rows < 2
    && compact.rows >= 2
    && choiceCount > natural.columns;

  return {
    density: canImprove ? "compact" : "natural",
    cardHeight: canImprove ? compactCardHeight : naturalCardHeight,
  };
}

export function getOptionGridFillLayout({
  height, cardHeight, gap, pagerHeight, choiceCount, capacity,
}) {
  const positivePixels = (value, fallback = 0) => (
    Number.isFinite(value) && value > 0 ? value : fallback
  );
  const intrinsicHeight = positivePixels(cardHeight, 1);
  const columns = Math.max(1, Math.floor(positivePixels(capacity?.columns, 1)));
  const fittingRows = Math.max(1, Math.floor(positivePixels(capacity?.rows, 1)));
  const totalRows = Math.max(1, Math.ceil(
    Math.floor(positivePixels(choiceCount)) / columns,
  ));
  const rows = Math.min(fittingRows, totalRows);
  const natural = { rows, cardHeight: intrinsicHeight, fills: false };
  const frameHeight = positivePixels(height);
  if (rows < 2 || frameHeight === 0) return natural;

  const rowGap = positivePixels(gap);
  const pagerSpace = capacity?.needsPager
    ? positivePixels(pagerHeight) + rowGap
    : 0;
  const available = frameHeight - pagerSpace - rowGap * (rows - 1);
  const filledHeight = Math.max(intrinsicHeight, Math.floor(available / rows));
  return { rows, cardHeight: filledHeight, fills: filledHeight > intrinsicHeight };
}
