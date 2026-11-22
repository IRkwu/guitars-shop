import Dialog from "../../../shared/ui/Dialog.jsx";
import AdminUserRoleField from "./AdminUserRoleField.jsx";

export default function UserManagementDialog({
  userItem,
  actorId,
  busy,
  onRequestChange,
  onClose,
  triggerRef,
  fallbackFocusRef,
}) {
  const isSelf = userItem && String(userItem.id) === String(actorId);
  const displayName = userItem ? `${userItem.firstName} ${userItem.lastName}`.trim() : "";

  return (
    <Dialog
      open={Boolean(userItem)}
      id="admin-user-management-dialog"
      title="Gestionar acceso"
      className="admin-confirmation admin-user-access-dialog"
      triggerRef={triggerRef}
      fallbackFocusRef={fallbackFocusRef}
      onClose={onClose}
    >
      {userItem ? (
        <>
          <div>
            <p><strong>{displayName}</strong></p>
            <p className="admin-users__identity-text">{userItem.email}</p>
          </div>
          <AdminUserRoleField
            userItem={userItem}
            actorId={actorId}
            busy={busy}
            onRequestChange={onRequestChange}
          />
          <p>Estado de la cuenta · {userItem.isActive ? "Activo" : "Inactivo"}</p>
          {isSelf ? <p className="admin-users__self-note">Tu cuenta. El rol y el acceso son de solo lectura.</p> : null}
          <div className="admin-confirmation__actions">
            <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>
              Cerrar
            </button>
            <button
              type="button"
              className={userItem.isActive ? "admin-button admin-button--danger" : "admin-button"}
              disabled={isSelf || busy}
              onClick={() => onRequestChange(userItem, { type: userItem.isActive ? "deactivate" : "activate" })}
            >
              {userItem.isActive ? "Desactivar usuario" : "Activar usuario"}
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
