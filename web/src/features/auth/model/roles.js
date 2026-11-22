export const USER_ROLES = Object.freeze(["user", "catalog_manager", "admin"]);

export const USER_ROLE_LABELS = Object.freeze({
  user: "Usuario",
  catalog_manager: "Gestor de catálogo",
  admin: "Administrador",
});

export const isKnownUserRole = (role) => USER_ROLES.includes(role);

export const permissionsForRole = (role) =>
  Object.freeze({
    canAccessAdmin: role === "admin" || role === "catalog_manager",
    canManageCatalog: role === "admin" || role === "catalog_manager",
    canManageUsers: role === "admin",
    canManageCommerce: role === "admin",
  });
