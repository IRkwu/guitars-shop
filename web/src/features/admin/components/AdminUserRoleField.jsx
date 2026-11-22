import { USER_ROLES, USER_ROLE_LABELS } from "../../auth/model/roles.js";

export default function AdminUserRoleField({
  userItem,
  actorId,
  busy,
  onRequestChange,
}) {
  const name = `${userItem.firstName} ${userItem.lastName}`.trim();
  const self = String(userItem.id) === String(actorId);
  const label = self
    ? `Rol de ${name}. No puedes modificar tu propia cuenta.`
    : `Rol de ${name}`;

  return (
    <label className="admin-users__role-label">
      <span>Rol</span>
      <select
        aria-label={label}
        value={userItem.role}
        disabled={self || busy}
        onChange={(event) =>
          onRequestChange(userItem, {
            type: "role",
            nextRole: event.currentTarget.value,
          })
        }
      >
        {USER_ROLES.map((role) => (
          <option key={role} value={role}>
            {USER_ROLE_LABELS[role]}
          </option>
        ))}
      </select>
    </label>
  );
}
