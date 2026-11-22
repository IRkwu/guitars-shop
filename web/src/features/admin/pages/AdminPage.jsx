import { Outlet } from "react-router-dom";
import WorkspaceShell from "../../../app/components/WorkspaceShell.jsx";
import { routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import "../styles/admin.css";

export default function AdminPage() {
  const permissions = useAuth();
  const navigation = [
    { label: "Usuarios", to: routes.admin.users, permission: "canManageUsers" },
    { label: "Pedidos", to: routes.admin.orders, permission: "canManageCommerce" },
    { label: "Guitarras", to: routes.admin.guitars, permission: "canManageCatalog" },
    { label: "Componentes", to: routes.admin.components, permission: "canManageCatalog" },
    { label: "Envíos", to: routes.admin.shipments, permission: "canManageCommerce" },
  ].filter((item) => permissions[item.permission]);

  return (
    <WorkspaceShell
      variant="admin"
      eyebrow="Operaciones"
      title="Administración"
      titleId="admin-navigation-title"
      navigationLabel="Secciones de administración"
      mainLabel="Espacio de trabajo de administración"
      navigation={navigation}
    >
      <Outlet />
    </WorkspaceShell>
  );
}
