import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import { routes } from "../../../app/routes.js";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import CustomizerDraftRow from "./CustomizerDraftRow.jsx";
import styles from "./CustomizerDraftMenu.module.css";

function FolderIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M2.5 5.5h5l1.5 2h8.5v7a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 2.5 14.5z" />
      <path d="M2.5 8h15" />
    </svg>
  );
}

export default function CustomizerDraftMenu({
  isOpen,
  drafts,
  catalog,
  selectedDraftId,
  openingDraftId,
  openDraftError,
  disabled = false,
  onToggle,
  onClose,
  onNewDraft,
  onOpenDraft,
  onRetryOpenDraft,
}) {
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const triggerId = "customizer-drafts-trigger";
  const menuId = "customizer-drafts-menu";
  const listErrorMessage = drafts.error
    ? getFormErrorMessage(drafts.error, "No pudimos cargar tus borradores recientes.")
    : "";
  const openErrorMessage = openDraftError
    ? presentError(openDraftError, "No pudimos abrir este borrador.", "customizer")
    : "";

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeWhenOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", closeWhenOutside);
    return () => document.removeEventListener("pointerdown", closeWhenOutside);
  }, [isOpen, onClose]);

  const handleKeyDown = (event) => {
    if (event.key !== "Escape" || !isOpen) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={styles.root}
      onKeyDownCapture={handleKeyDown}
      data-customizer-drafts-menu=""
    >
      <button
        ref={triggerRef}
        id={triggerId}
        className={styles.trigger}
        type="button"
        aria-expanded={isOpen}
        aria-controls={menuId}
        aria-label="Mis borradores"
        disabled={disabled}
        onClick={onToggle}
      >
        <FolderIcon />
        <span>Mis borradores</span>
        <svg
          className={isOpen ? styles.chevronOpen : styles.chevron}
          viewBox="0 0 20 20"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </button>

      <section
        id={menuId}
        className={styles.menu}
        aria-label="Borradores recientes"
        hidden={!isOpen}
        aria-busy={drafts.isLoading || undefined}
      >
        <header className={styles.heading}>
          <div>
            <h2>Recientes</h2>
            <p>{drafts.total} {drafts.total === 1 ? "borrador" : "borradores"}</p>
          </div>
          <button
            type="button"
            className={styles.newButton}
            disabled={disabled}
            onClick={onNewDraft}
          >
            + Nueva guitarra
          </button>
        </header>

        {drafts.isLoading ? (
          <p className={styles.status} role="status">Cargando borradores…</p>
        ) : null}

        {listErrorMessage ? (
          <div className={styles.errorState}>
            <InlineAlert variant="request">{listErrorMessage}</InlineAlert>
            <button
              type="button"
              className={styles.retryButton}
              onClick={drafts.reload}
            >
              Reintentar
            </button>
          </div>
        ) : null}

        {openErrorMessage ? (
          <div className={styles.errorState}>
            <InlineAlert variant="request">{openErrorMessage}</InlineAlert>
            {openDraftError.canRetry ? (
              <button
                type="button"
                className={styles.retryButton}
                disabled={Boolean(openingDraftId)}
                onClick={onRetryOpenDraft}
              >
                Reintentar apertura
              </button>
            ) : null}
          </div>
        ) : null}

        {!drafts.isLoading && !drafts.error && drafts.items.length === 0 ? (
          <p className={styles.empty}>
            Aún no tienes borradores. Guarda una configuración para volver a ella después.
          </p>
        ) : null}

        {drafts.items.length > 0 ? (
          <ul className={styles.list}>
            {drafts.items.map((build) => (
              <CustomizerDraftRow
                key={build.buildId}
                build={build}
                catalog={catalog}
                variant="recent"
                isOpening={openingDraftId === build.buildId}
                isSelected={selectedDraftId === build.buildId}
                openLabel="Continuar editando"
                onOpen={onOpenDraft}
              />
            ))}
          </ul>
        ) : null}

        <footer className={styles.footer}>
          <Link to={routes.profile.drafts} onClick={onClose}>
            Ver todos los borradores <span aria-hidden="true">→</span>
          </Link>
        </footer>
      </section>
    </div>
  );
}
