import { Navigate } from "react-router-dom";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { routes } from "../../../app/routes.js";

export default function AdminIndexPage() {
  const { canManageUsers, canManageCatalog } = useAuth();
  if (canManageUsers) return <Navigate to={routes.admin.users} replace />;
  if (canManageCatalog) return <Navigate to={routes.admin.guitars} replace />;
  return <Navigate to={routes.home} replace />;
}
