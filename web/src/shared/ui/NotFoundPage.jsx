import { Link } from "react-router-dom";
import { routes } from "../../app/routes.js";

export default function NotFoundPage({
  title = "Página no encontrada",
  message = "La dirección que buscas no existe o ya no está disponible.",
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="not-found-page"
      aria-labelledby="not-found-title"
    >
      <p aria-hidden="true">404</p>
      <h1 id="not-found-title">{title}</h1>
      <p>{message}</p>
      <Link className="not-found-page__recovery-link" to={routes.home}>
        Volver al inicio
      </Link>
    </main>
  );
}
