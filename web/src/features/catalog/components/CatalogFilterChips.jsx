import { useLayoutEffect, useRef } from "react";
import { Icon } from "@iconify/react";
import { describeCatalogChips } from "../model/catalogFacetModel.js";
import styles from "./CatalogFilterChips.module.css";

export default function CatalogFilterChips({ filters, facets, onChange, fallbackFocusRef }) {
  const chips = describeCatalogChips(filters, facets);
  const buttonRefs = useRef(new Map());
  const pendingFocus = useRef(null);
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending || chips.some((chip) => chip.id === pending.removed)) return;
    pendingFocus.current = null;
    const target = buttonRefs.current.get(pending.next) ?? buttonRefs.current.get(pending.previous)
      ?? fallbackFocusRef?.current;
    target?.focus();
  }, [chips, fallbackFocusRef]);
  const removeChip = (chip, index) => {
    if (document.activeElement === buttonRefs.current.get(chip.id)) {
      pendingFocus.current = { removed: chip.id, next: chips[index + 1]?.id, previous: chips[index - 1]?.id };
    }
    onChange({ [chip.key]: Array.isArray(filters[chip.key])
      ? filters[chip.key].filter((value) => value !== chip.value) : chip.value });
  };
  if (!chips.length) return null;
  return <div className={styles.chips} aria-label="Filtros aplicados">
    {chips.map((chip, index) => <button key={chip.id} type="button"
      ref={(node) => { if (node) buttonRefs.current.set(chip.id, node); else buttonRefs.current.delete(chip.id); }}
      aria-label={`Quitar filtro ${chip.label}`} onClick={() => removeChip(chip, index)}>
      {chip.label}<Icon icon="mdi:close" width="16" height="16" aria-hidden="true" />
    </button>)}
  </div>;
}
