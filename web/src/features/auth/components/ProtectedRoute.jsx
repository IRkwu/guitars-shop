import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import LoadingScreen from "../../../shared/ui/LoadingScreen.jsx";
import ServiceUnavailablePage from "../../../shared/ui/ServiceUnavailablePage.jsx";
import { routes } from "../../../app/routes.js";

const getIntendedLocation = (location) => ({
  pathname: location.pathname,
  search: location.search,
  hash: location.hash,
});

export default function ProtectedRoute({ children }) {
  const location = useLocation();
  const { status, user, refreshSession } = useAuth();

  if (status === "checking") {
    return <LoadingScreen message="Comprobando tu sesión..." />;
  }

  if (status === "unavailable") {
    return <ServiceUnavailablePage onRetry={refreshSession} />;
  }

  if (status !== "authenticated" || !user) {
    return (
      <Navigate
        to={routes.login}
        replace
        state={{ from: getIntendedLocation(location) }}
      />
    );
  }

  return children ?? <Outlet />;
}
