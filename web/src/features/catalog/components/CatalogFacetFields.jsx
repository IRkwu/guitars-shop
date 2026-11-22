import { useEffect, useState } from "react";
import { MAX_CLP } from "../../../shared/api/responseValidation.js";
import { validatePriceRange } from "../model/catalogFiltersModel.js";
import styles from "./CatalogFacetFields.module.css";

function CatalogPriceFields({ filters, onChange, onValidityChange, resetKey, idPrefix }) {
  const [raw, setRaw] = useState({ min: filters.minPrice ?? "", max: filters.maxPrice ?? "" });
  const [error, setError] = useState("");
  useEffect(() => {
    setRaw({ min: filters.minPrice ?? "", max: filters.maxPrice ?? "" });
    setError("");
    onValidityChange(true);
  }, [filters.minPrice, filters.maxPrice, onValidityChange, resetKey]);
  const change = (key, value) => {
    const next = { ...raw, [key]: value };
    setRaw(next);
    const range = validatePriceRange(next.min, next.max);
    setError(range.error);
    onValidityChange(range.valid);
    if (range.valid) onChange({ minPrice: range.minPrice, maxPrice: range.maxPrice });
  };
  const errorId = idPrefix + "-price-error";
  return <fieldset className={styles.group}>
    <legend>Precio · CLP</legend>
    <div className={styles.priceRow}>
      <label htmlFor={idPrefix + "-price-min"}>Desde
        <input id={idPrefix + "-price-min"} type="text" inputMode="numeric" pattern="[0-9]*"
          maxLength={String(MAX_CLP).length} value={raw.min}
          onChange={(e) => change("min", e.target.value)} aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined} />
      </label>
      <label htmlFor={idPrefix + "-price-max"}>Hasta
        <input id={idPrefix + "-price-max"} type="text" inputMode="numeric" pattern="[0-9]*"
          maxLength={String(MAX_CLP).length} value={raw.max}
          onChange={(e) => change("max", e.target.value)} aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined} />
      </label>
    </div>
    {error ? <p id={errorId} role="alert">{error}</p> : null}
  </fieldset>;
}

function FacetOptions({ name, filters, options, onChange, idPrefix }) {
  return options.map((option, index) => {
    const selected = filters[name].includes(option.value);
    const id = idPrefix + "-" + name + "-" + index;
    return <label key={option.value} htmlFor={id} className={styles.option}>
      <input id={id} type="checkbox" checked={selected} disabled={!selected && option.count === 0}
        onChange={(event) => onChange({ [name]: event.target.checked
          ? [...filters[name], option.value] : filters[name].filter((value) => value !== option.value) })} />
      <span>{option.label}</span><span className={styles.count}>{option.count}</span>
    </label>;
  });
}

export default function CatalogFacetFields({ filters, facets, onChange, onReset,
  onValidityChange, resetKey, idPrefix }) {
  return <div className={styles.form}>
    <CatalogPriceFields filters={filters} onChange={onChange} onValidityChange={onValidityChange}
      resetKey={resetKey} idPrefix={idPrefix} />
    {facets.brands.length ? <fieldset className={styles.group}><legend>Marca</legend>
      <FacetOptions name="brands" filters={filters} options={facets.brands} onChange={onChange} idPrefix={idPrefix} />
    </fieldset> : null}
    <fieldset className={styles.group}><legend>Disponibilidad</legend>
      <label className={styles.option}><input type="checkbox" checked={filters.inStock}
        onChange={(e) => onChange({ inStock: e.target.checked })} />Solo disponibles</label>
    </fieldset>
    {facets.colors.length || facets.woods.length ? <details className={styles.group}>
      <summary>Acabado y madera</summary>
      {facets.colors.length ? <fieldset className={styles.group}><legend>Color</legend>
        <FacetOptions name="colors" filters={filters} options={facets.colors} onChange={onChange} idPrefix={idPrefix} />
      </fieldset> : null}
      {facets.woods.length ? <fieldset className={styles.group}><legend>Madera</legend>
        <FacetOptions name="woods" filters={filters} options={facets.woods} onChange={onChange} idPrefix={idPrefix} />
      </fieldset> : null}
    </details> : null}
    {facets.frets.length ? <details className={styles.group}><summary>Mástil y trastes</summary>
      <FacetOptions name="frets" filters={filters} options={facets.frets} onChange={onChange} idPrefix={idPrefix} />
    </details> : null}
    <button type="button" className={styles.reset} onClick={onReset}>Limpiar filtros</button>
  </div>;
}
