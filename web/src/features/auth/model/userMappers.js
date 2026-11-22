import {
  assertRecord,
  invalidResponse,
  positiveInteger,
  requiredDate,
  requiredString,
} from "../../../shared/api/responseValidation.js";
import { isKnownUserRole } from "./roles.js";

export const mapUserRead = (payload) => {
  const response = assertRecord(payload, "User");
  const role = requiredString(response.role, "role");

  if (!isKnownUserRole(role)) {
    throw invalidResponse("The role response field was invalid.");
  }

  return Object.freeze({
    id: positiveInteger(response.id, "id"),
    firstName: requiredString(response.first_name, "first_name"),
    lastName: requiredString(response.last_name, "last_name"),
    email: requiredString(response.email, "email"),
    phone: requiredString(response.phone, "phone"),
    birthDate: requiredDate(response.birth_date, "birth_date"),
    rut: requiredString(response.rut, "rut"),
    role,
  });
};
