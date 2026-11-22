import { formatDate } from "../../../utils/common.js";
import { resolveCustomizerAsset } from "../assets/customizerAssetManifest.js";
import {
  getCustomBuildDraftProgress,
  getCustomBuildDraftTitle,
} from "../model/customBuildDraftPresentation.js";
import styles from "./CustomizerDraftRow.module.css";

function DraftBodyOutline() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M21 8c-4 4-7 5-10 4-2 0-3 2-2 4l3 6c1 2 1 4 0 6l-3 7c-1 3 2 5 7 5h15c5 0 7-2 6-5l-3-7c-1-2-1-4 0-6l3-6c1-2 0-4-2-4-3 1-6 0-10-4" />
      <path d="M21 9h6m-6 4h6m-6 4h6" />
    </svg>
  );
}

export default function CustomizerDraftRow({
  build,
  catalog,
  isOpening = false,
  isSelected = false,
  variant = "account",
  openLabel = "Abrir borrador",
  onOpen,
}) {
  const body = catalog?.bodies?.find((item) => item.code === build.bodyCode);
  const title = getCustomBuildDraftTitle(build, catalog);
  const asset = resolveCustomizerAsset("body", build.bodyCode);
  const thumbnail = asset.thumbnailUrl || body?.imageUrl || asset.url;
  const updatedDate = formatDate(build.updatedAt) || "Fecha no disponible";
  const progress = variant === "account"
    ? getCustomBuildDraftProgress(build, catalog)
    : null;
  const progressLabel = progress
    ? progress.available
      ? `${progress.completed} de ${progress.total} etapas obligatorias completadas`
      : "Progreso no disponible con el catálogo actual"
    : "";
  const pendingLabel = !progress
    ? ""
    : !progress.available
      ? "Revisa las piezas con el catálogo actual."
      : progress.pendingLabels.length > 0
        ? `Pendientes: ${progress.pendingLabels.join(", ")}.`
        : "Todas las etapas obligatorias están completas.";

  return (
    <li
      className={styles.row}
      data-variant={variant}
      data-custom-build-draft-id={build.buildId}
      aria-current={isSelected ? "true" : undefined}
    >
      <span className={styles.thumbnail} aria-hidden="true">
        {thumbnail ? (
          <img src={thumbnail} alt="" loading="lazy" />
        ) : (
          <DraftBodyOutline />
        )}
      </span>
      <span className={styles.content}>
        <strong className={styles.title}>{title}</strong>
        <span className={styles.bodyName}>
          Cuerpo: {body?.name?.trim() || "No disponible en el catálogo"}
        </span>
        <span className={styles.updated}>Actualizado el {updatedDate}</span>
        {progress ? (
          <>
            <span className={styles.progress}>{progressLabel}</span>
            <span className={styles.pending}>{pendingLabel}</span>
          </>
        ) : null}
      </span>
      <button
        type="button"
        className={styles.openButton}
        disabled={isOpening}
        aria-label={`${openLabel}: ${title}`}
        onClick={() => onOpen?.(build.buildId)}
      >
        {isOpening ? "Abriendo…" : openLabel}
      </button>
    </li>
  );
}
