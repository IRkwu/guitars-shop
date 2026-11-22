import { Link, useNavigate, useRouteError } from "react-router-dom";
import { routes } from "../../app/routes.js";
import { AppError, normalizeRequestId } from "../errors/AppError.js";

const getSafeRequestId = (error) => {
  if (!(error instanceof AppError)) return null;

  return normalizeRequestId(error.requestId);
};

export default function RouteErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();
  const requestId = getSafeRequestId(error);

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="route-error-page"
      role="alert"
      aria-labelledby="route-error-title"
    >
      <h1 id="route-error-title">No pudimos cargar esta página</h1>
      <p>
        Esta vista no pudo cargarse. Reintenta o vuelve al inicio para continuar.
      </p>
      {requestId && (
        <p>
          ID de solicitud para soporte: <code>{requestId}</code>
        </p>
      )}
      <button type="button" onClick={() => navigate(0)}>
        Reintentar
      </button>
      <Link to={routes.home}>Volver al inicio</Link>
    </main>
  );
}
