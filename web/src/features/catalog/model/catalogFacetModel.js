import { normalizeCatalogFilters, normalizeFacetText } from "./catalogFiltersModel.js";

export const FACET_FIELDS = Object.freeze({
  brands: "brand", colors: "color", woods: "woodType", frets: "fretCount",
});
function itemValue(item, key) {
  const value = item[FACET_FIELDS[key]];
  if (key === "frets") return Number.isSafeInteger(value) && value > 0 && value <= 100
    ? String(value) : "";
  return normalizeFacetText(value);
}
function matches(item, filters, omitFacet = null) {
  const text = [item.code, item.name, item.brand, item.description].filter(Boolean)
    .join(" ").toLocaleLowerCase("es-CL");
  if (filters.search && !text.includes(filters.search.toLocaleLowerCase("es-CL"))) return false;
  if (filters.inStock && !(Number.isSafeInteger(item.stockAvailable) && item.stockAvailable > 0)) return false;
  const bounded = filters.minPrice !== null || filters.maxPrice !== null;
  if (bounded && !Number.isSafeInteger(item.priceClp)) return false;
  if (filters.minPrice !== null && item.priceClp < filters.minPrice) return false;
  if (filters.maxPrice !== null && item.priceClp > filters.maxPrice) return false;
  return Object.keys(FACET_FIELDS).every((key) => key === omitFacet ||
    !filters[key].length || filters[key].includes(itemValue(item, key)));
}
export function filterCatalogItems(items, values = {}) {
  const filters = normalizeCatalogFilters(values);
  const result = items.filter((item) => matches(item, filters));
  if (filters.sort === "name-asc") return result.sort((a, b) =>
    a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  if (filters.sort === "price-asc") return result.sort((a, b) =>
    (a.priceClp ?? Infinity) - (b.priceClp ?? Infinity) || a.code.localeCompare(b.code));
  if (filters.sort === "price-desc") return result.sort((a, b) =>
    (b.priceClp ?? -Infinity) - (a.priceClp ?? -Infinity) || a.code.localeCompare(b.code));
  return result;
}
export function deriveCatalogFacets(items, values = {}) {
  const filters = normalizeCatalogFilters(values);
  return Object.fromEntries(Object.keys(FACET_FIELDS).map((key) => {
    const options = new Map();
    items.forEach((item) => {
      const value = itemValue(item, key);
      if (!value || options.has(value)) return;
      const label = key === "frets" ? value + " trastes"
        : String(item[FACET_FIELDS[key]]).trim().replace(/\s+/gu, " ");
      options.set(value, { value, label, count: 0 });
    });
    filters[key].forEach((value) => {
      if (!options.has(value)) options.set(value, {
        value, label: key === "frets" ? value + " trastes" : value, count: 0,
      });
    });
    items.forEach((item) => {
      if (!matches(item, filters, key)) return;
      const option = options.get(itemValue(item, key));
      if (option) option.count += 1;
    });
    const sorted = [...options.values()].sort((a, b) => key === "frets"
      ? Number(a.value) - Number(b.value) : a.label.localeCompare(b.label, "es-CL"));
    return [key, Object.freeze(sorted.map(Object.freeze))];
  }));
}
export function describeCatalogChips(filters, facets) {
  const normalized = normalizeCatalogFilters(filters);
  const chips = Object.keys(FACET_FIELDS).flatMap((key) => normalized[key].map((value) => ({
    id: key + ":" + value, key, value,
    label: facets[key]?.find((option) => option.value === value)?.label ?? value,
  })));
  if (normalized.inStock) chips.push({ id: "inStock", key: "inStock", value: false, label: "Solo disponibles" });
  if (normalized.minPrice !== null) chips.push({ id: "minPrice", key: "minPrice", value: null,
    label: "Desde $" + normalized.minPrice.toLocaleString("es-CL") });
  if (normalized.maxPrice !== null) chips.push({ id: "maxPrice", key: "maxPrice", value: null,
    label: "Hasta $" + normalized.maxPrice.toLocaleString("es-CL") });
  return chips;
}
