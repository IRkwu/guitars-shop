import { useRef, useState } from "react";
import GuitarPartIcon from "../../../../shared/ui/GuitarPartIcon.jsx";
import SelectedBodiesDialog from "./SelectedBodiesDialog.jsx";
import { optionCompatibility, selectedBodyItems } from "../model/bodyCompatibility.js";

export default function BodyCompatibilitySelector({
  busy = false,
  componentType = null,
  optionsState,
  readOnly = false,
  selectedCodes = [],
  validationMessage = "",
  onSelectionChange,
}) {
  const codes = Array.isArray(selectedCodes) ? selectedCodes : [];
  const selected = new Set(codes);
  const options = optionsState.options;
  const blocked = readOnly || busy;
  const selectedDialogTriggerRef = useRef(null);
  const [selectedDialogOpen, setSelectedDialogOpen] = useState(false);
  const selectedItems = selectedBodyItems(
    codes,
    options,
    optionsState.selectedLabels,
    componentType
  );
  const resultStart = options.length === 0 ? 0 : (optionsState.page - 1) * optionsState.pageSize + 1;
  const resultEnd = Math.min(optionsState.page * optionsState.pageSize, optionsState.total);

  const changeSelection = (codes, selectedOption = null) => {
    if (!blocked) onSelectionChange(codes, selectedOption);
  };

  return (
    <section className="catalog-body-compatibility" aria-labelledby="catalog-body-compatibility-title">
      <div className="catalog-body-compatibility__heading">
        <h3 id="catalog-body-compatibility-title">Compatibilidad con cuerpos</h3>
        <p>
          Solo aparecen cuerpos activos ya publicados; un borrador nuevo estará disponible después de publicarse.
          Un resultado vacío no significa compatibilidad universal.
        </p>
      </div>

      {validationMessage ? (
        <p className="catalog-characteristics-warning" role="alert">
          {validationMessage}
        </p>
      ) : null}

      <div className="catalog-body-compatibility__search">
        <label htmlFor="catalog-body-compatibility-search">Buscar cuerpos por nombre o código</label>
        <input
          autoComplete="off"
          className="catalog-editor-input"
          id="catalog-body-compatibility-search"
          maxLength={100}
          onChange={(event) => optionsState.onSearchChange(event.target.value)}
          type="search"
          value={optionsState.search}
        />
      </div>

      <p className="catalog-body-compatibility__status" role="status" aria-live="polite" aria-atomic="true">
        {optionsState.status === "loading"
          ? "Buscando cuerpos activos…"
          : optionsState.status === "ready"
            ? optionsState.total === 0
              ? "No hay cuerpos activos para esta búsqueda. El resultado vacío no representa compatibilidad universal."
              : `Mostrando ${resultStart}–${resultEnd} de ${optionsState.total} cuerpos activos; página ${optionsState.page} de ${optionsState.pageCount}.`
            : optionsState.status === "error"
              ? "No se pudo cargar la lista de cuerpos."
              : optionsState.status === "unavailable"
                ? optionsState.errorMessage
                : "Selecciona una categoría para consultar los cuerpos."}
      </p>

      {optionsState.status === "error" ? (
        <div className="catalog-body-compatibility__error" role="alert">
          <p>{optionsState.errorMessage || "No se pudo cargar la lista de cuerpos."}</p>
          <button className="catalog-admin-control" type="button" onClick={optionsState.retry}>
            Reintentar búsqueda
          </button>
        </div>
      ) : null}

      {optionsState.status === "ready" && optionsState.total > 0 ? (
        <fieldset className="catalog-body-compatibility__results">
          <legend>Cuerpos encontrados</legend>
          <ul>
            {options.map((option, index) => {
              const isSelected = selected.has(option.code);
              const compatibility = optionCompatibility(option, componentType);
              const atLimit = !isSelected && selected.size >= 1000;
              const disabled = blocked || (!isSelected && (!compatibility.compatible || atLimit));
              const itemId = `catalog-body-option-${index}`;
              const detailId = `${itemId}-details`;
              const explanation = atLimit
                ? "Se alcanzó el máximo de cuerpos compatibles."
                : compatibility.status;

              return (
                <li key={option.code}>
                  <label
                    className="catalog-body-compatibility__option"
                    data-selected={isSelected ? "true" : "false"}
                    htmlFor={itemId}
                  >
                    <input
                      aria-describedby={detailId}
                      checked={isSelected}
                      disabled={disabled}
                      id={itemId}
                      onChange={() =>
                        changeSelection(
                          isSelected
                            ? codes.filter((code) => code !== option.code)
                            : [...codes, option.code],
                          isSelected ? null : option
                        )
                      }
                      type="checkbox"
                    />
                    <span
                      className="catalog-body-compatibility__visual"
                      aria-hidden="true"
                    >
                      <GuitarPartIcon
                        category="body"
                        className="catalog-body-compatibility__icon"
                      />
                    </span>
                    <span className="catalog-body-compatibility__option-copy">
                      <span className="catalog-body-compatibility__option-name">
                        <strong>{option.name}</strong>
                        <code>{option.code}</code>
                      </span>
                      <span
                        className={compatibility.compatible ? "is-compatible" : "is-incompatible"}
                        id={detailId}
                      >
                        {explanation}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ) : optionsState.status === "ready" ? (
        <p className="catalog-body-compatibility__empty">
          La lista no selecciona cuerpos por defecto ni confirma compatibilidad universal.
        </p>
      ) : null}

      {optionsState.status === "ready" && optionsState.total > optionsState.pageSize ? (
        <nav className="catalog-body-compatibility__pagination" aria-label="Paginación de cuerpos compatibles">
          <button
            className="catalog-admin-control"
            disabled={optionsState.page <= 1 || busy}
            onClick={() => optionsState.onPageChange(optionsState.page - 1)}
            type="button"
          >
            Anterior
          </button>
          <button
            className="catalog-admin-control"
            disabled={optionsState.page >= optionsState.pageCount || busy}
            onClick={() => optionsState.onPageChange(optionsState.page + 1)}
            type="button"
          >
            Siguiente
          </button>
        </nav>
      ) : null}

      <button
        aria-expanded={selectedDialogOpen}
        aria-haspopup="dialog"
        className="catalog-admin-control catalog-body-compatibility__selected-trigger"
        onClick={() => setSelectedDialogOpen(true)}
        ref={selectedDialogTriggerRef}
        type="button"
      >
        Ver seleccionados ({codes.length})
      </button>

      <SelectedBodiesDialog
        blocked={blocked}
        items={selectedItems}
        onClose={() => setSelectedDialogOpen(false)}
        onRemove={(code) => changeSelection(codes.filter((value) => value !== code))}
        open={selectedDialogOpen}
        triggerRef={selectedDialogTriggerRef}
      />
    </section>
  );
}
