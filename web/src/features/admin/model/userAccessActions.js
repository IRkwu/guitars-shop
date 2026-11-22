import { isKnownUserRole } from "../../auth/model/roles.js";

export function userAccessPatch(action) {
  if (action.type === "role" && isKnownUserRole(action.nextRole)) {
    return { role: action.nextRole };
  }
  if (action.type === "activate") return { isActive: true };
  if (action.type === "deactivate") return { isActive: false };
  throw new TypeError("Acción de acceso inválida.");
}
