import { useState } from "react";
import { Link } from "react-router-dom";
import { routes } from "../../app/routes.js";
import { presentError } from "../errors/errorPresentation.js";
import InlineAlert from "./InlineAlert.jsx";

export default function ServiceUnavailablePage({ onRetry }) {
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");

  const handleRetry = async () => {
    if (!onRetry || isRetrying) return;

    setIsRetrying(true);
    setRetryError("");
    try {
      await onRetry();
    } catch (error) {
      setRetryError(
        presentError(
          error,
          "No fue posible comprobar el servicio.",
          "session_retry",
        )
      );
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="service-unavailable-page"
      aria-labelledby="service-unavailable-title"
      aria-busy={isRetrying}
    >
      <h1 id="service-unavailable-title">Servicio temporalmente no disponible</h1>
      <p>
        No podemos comprobar tu sesión en este momento. Tu identidad no se ha
        marcado como anónima hasta poder comprobarla.
      </p>
      <p role="status" aria-live="polite">
        {isRetrying ? "Comprobando nuevamente..." : "Puedes reintentar ahora."}
      </p>
      {retryError ? <InlineAlert variant="request">{retryError}</InlineAlert> : null}
      <button
        type="button"
        className="service-unavailable-page__retry"
        onClick={() => void handleRetry()}
        disabled={!onRetry || isRetrying}
        aria-busy={isRetrying}
      >
        {isRetrying ? "Reintentando..." : "Reintentar"}
      </button>
      <Link className="service-unavailable-page__recovery-link" to={routes.login}>
        Abrir recuperación de sesión
      </Link>
      <Link className="service-unavailable-page__home-link" to={routes.home}>
        Volver al inicio
      </Link>
    </main>
  );
}
