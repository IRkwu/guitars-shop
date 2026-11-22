import { Outlet } from "react-router-dom";
import WorkspaceShell from "../../../app/components/WorkspaceShell.jsx";
import { routes } from "../../../app/routes.js";
import "../styles/account.css";

const navigation = [
  { label: "Perfil", to: routes.profile.userData },
  { label: "Direcciones", to: routes.profile.address },
  { label: "Pedidos", to: routes.profile.orders },
  { label: "Envíos", to: routes.profile.shipments },
  { label: "Favoritos", to: routes.profile.wishlist },
  { label: "Mis borradores", to: routes.profile.drafts },
  { label: "Reseñas", to: routes.profile.reviews },
];

export default function ProfilePage() {
  return (
    <WorkspaceShell
      variant="account"
      eyebrow="Área de clientes"
      title="Mi cuenta"
      sidebarLabel="Navegación de la cuenta"
      navigation={navigation}
    >
      <Outlet />
    </WorkspaceShell>
  );
}
