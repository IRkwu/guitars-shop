const safeImageSource = (value) => {
  if (typeof value !== "string") return null;
  const source = value.trim();
  if (source.length === 0) return null;

  if (source.startsWith("/")) {
    return source.startsWith("//") || source.startsWith("/\\") ? null : source;
  }

  try {
    const parsed = new URL(source);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? source
      : null;
  } catch {
    return null;
  }
};

export const catalogInventorySupportsCustomizerThumbnail = (item) =>
  item?.resourceKind === "body" || item?.resourceKind === "component";

export const catalogInventoryImageSourceCandidates = (item, asset = null) => {
  const sources = [];
  const photograph = safeImageSource(item?.imageLink);
  if (photograph) sources.push(photograph);

  if (catalogInventorySupportsCustomizerThumbnail(item) && asset?.status === "ready") {
    const thumbnail = safeImageSource(asset.thumbnailUrl ?? asset.url);
    if (thumbnail && !sources.includes(thumbnail)) sources.push(thumbnail);
  }

  return sources;
};

export const catalogInventoryImageKey = (item) =>
  JSON.stringify([
    item?.resourceKind ?? null,
    item?.category ?? null,
    item?.code ?? null,
    item?.revisionId ?? null,
    item?.name ?? null,
    item?.imageLink ?? null,
  ]);

export const catalogInventoryImageSource = (item, asset = null, failure = null) => {
  const sources = catalogInventoryImageSourceCandidates(item, asset);
  const currentKey = catalogInventoryImageKey(item);
  const failedSource = failure?.itemKey === currentKey ? failure.source : null;
  if (failedSource === null) return sources[0] ?? null;

  const failedIndex = sources.indexOf(failedSource);
  return failedIndex < 0 ? null : sources[failedIndex + 1] ?? null;
};
