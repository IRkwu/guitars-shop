import {
  assertRecord,
  positiveInteger,
  requiredDate,
  requiredString,
} from "../../../shared/api/responseValidation.js";

export const mapProfile = (payload) => {
  const response = assertRecord(payload, "Profile");
  return Object.freeze({
    id: positiveInteger(response.id, "id"),
    firstName: requiredString(response.first_name, "first_name"),
    lastName: requiredString(response.last_name, "last_name"),
    email: requiredString(response.email, "email"),
    phone: requiredString(response.phone, "phone", { allowEmpty: true }),
    birthDate: requiredDate(response.birth_date, "birth_date"),
    rut: requiredString(response.rut, "rut", { allowEmpty: true }),
    role: requiredString(response.role, "role"),
  });
};

export const toProfilePatch = (patch) => {
  const source = assertRecord(patch, "Profile patch");
  const fieldMap = {
    firstName: "first_name",
    lastName: "last_name",
    email: "email",
    phone: "phone",
    currentPassword: "current_password",
    password: "password",
  };
  const transport = {};
  for (const [field, value] of Object.entries(source)) {
    const transportField = fieldMap[field];
    if (!transportField || value === undefined) continue;
    transport[transportField] = value;
  }
  return transport;
};
