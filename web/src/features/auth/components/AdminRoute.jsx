import { Link, Outlet } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import ProtectedRoute from "./ProtectedRoute.jsx";
import { routes } from "../../../app/routes.js";

function AdminAccess({ children, permission }) {
  const permissions = useAuth();

  if (!permissions[permission]) {
    return (
      <main id="main-content" tabIndex={-1} role="alert" aria-labelledby="admin-access-title">
        <h1 id="admin-access-title">Acceso restringido</h1>
        <p>No tienes permisos para consultar esta sección.</p>
        <Link to={routes.home}>Volver al inicio</Link>
      </main>
    );
  }

  return children ?? <Outlet />;
}

export default function AdminRoute({ children, permission = "canAccessAdmin" }) {
  return (
    <ProtectedRoute>
      <AdminAccess permission={permission}>{children}</AdminAccess>
    </ProtectedRoute>
  );
}
