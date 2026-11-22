import { useNavigate } from "react-router-dom";
import { routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import CustomizerDraftRow from "../../customizer/components/CustomizerDraftRow.jsx";
import { useCustomizerCatalog } from "../../customizer/hooks/useCustomizerCatalog.js";
import { useCustomBuildDrafts } from "../../customizer/hooks/useCustomBuildDrafts.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import styles from "./CustomBuildDraftsPage.module.css";

export default function CustomBuildDraftsPage() {
  const navigate = useNavigate();
  const { status: authStatus } = useAuth();
  const catalog = useCustomizerCatalog();
  const drafts = useCustomBuildDrafts({
    pageSize: 10,
    enabled: authStatus === "authenticated",
  });

  const openDraft = (buildId) => {
    navigate(`${routes.customizer}?draft=${encodeURIComponent(String(buildId))}`);
  };

  if (authStatus === "checking" || drafts.isLoading) {
    return (
      <section className="account-panel" aria-busy="true">
        <p className="account-panel__eyebrow">Área personal</p>
        <h2>Mis borradores</h2>
        <p className={styles.loading} role="status">Cargando tus borradores…</p>
      </section>
    );
  }

  if (drafts.error) {
    const message = getFormErrorMessage(
      drafts.error,
      "No pudimos cargar tus borradores.",
    );
    return (
      <section className="account-panel" aria-labelledby="custom-build-drafts-error-title">
        <p className="account-panel__eyebrow">Área personal</p>
        <h2 id="custom-build-drafts-error-title">Mis borradores</h2>
        <InlineAlert variant="request" className={styles.alert}>{message}</InlineAlert>
        <button
          type="button"
          className="account-button"
          onClick={drafts.reload}
        >
          Reintentar
        </button>
      </section>
    );
  }

  const pageCount = drafts.total === 0
    ? 1
    : Math.ceil(drafts.total / drafts.pageSize);

  return (
    <section className="account-panel account-panel--paginated" aria-labelledby="custom-build-drafts-title">
      <header className={`${styles.mobileHeading} account-panel__heading`}>
        <div>
          <p className="account-panel__eyebrow">Tus configuraciones guardadas</p>
          <h2 id="custom-build-drafts-title">Mis borradores</h2>
          <p className={styles.count}>
            {drafts.total} {drafts.total === 1 ? "borrador" : "borradores"}
          </p>
        </div>
        <div className={styles.headingAction}>
          <p className="account-panel__hint">
            Retoma una guitarra personalizada desde la última selección guardada.
          </p>
          {drafts.items.length > 0 ? (
            <button
              type="button"
              className="account-button"
              onClick={() => navigate(routes.customizer)}
            >
              + Nueva guitarra
            </button>
          ) : null}
        </div>
      </header>

      {drafts.items.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <svg viewBox="0 0 48 48" focusable="false">
              <path d="M21 8c-4 4-7 5-10 4-2 0-3 2-2 4l3 6c1 2 1 4 0 6l-3 7c-1 3 2 5 7 5h15c5 0 7-2 6-5l-3-7c-1-2-1-4 0-6l3-6c1-2 0-4-2-4-3 1-6 0-10-4" />
              <path d="M21 9h6m-6 4h6m-6 4h6" />
            </svg>
          </span>
          <div>
            <h3>Aún no tienes borradores</h3>
            <p>Guarda una configuración parcial o completa y podrás continuarla después.</p>
          </div>
          <button
            type="button"
            className="account-button"
            onClick={() => navigate(routes.customizer)}
          >
            Nueva guitarra
          </button>
        </div>
      ) : (
        <ul className={styles.list}>
          {drafts.items.map((build) => (
            <CustomizerDraftRow
              key={build.buildId}
              build={build}
              catalog={catalog}
              variant="account"
              openLabel="Continuar editando"
              onOpen={openDraft}
            />
          ))}
        </ul>
      )}

      {drafts.total > 0 ? (
        <PaginationControls
          page={drafts.page}
          pageCount={pageCount}
          total={drafts.total}
          label="Páginas de borradores"
          onPrevious={() => drafts.setPage(drafts.page - 1)}
          onNext={() => drafts.setPage(drafts.page + 1)}
        />
      ) : null}
    </section>
  );
}
