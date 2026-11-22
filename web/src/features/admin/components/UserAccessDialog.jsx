import { useRef } from "react";
import { USER_ROLE_LABELS } from "../../auth/model/roles.js";
import Dialog from "../../../shared/ui/Dialog.jsx";

const roleLabel = (role) => USER_ROLE_LABELS[role] ?? "Rol no reconocido";

export default function UserAccessDialog({
  open,
  action,
  user,
  busy,
  error,
  onConfirm,
  onClose,
  onAfterClose,
  triggerRef,
}) {
  const cancelButtonRef = useRef(null);
  const displayName = user
    ? `${user.firstName} ${user.lastName}`.trim()
    : "este usuario";
  const dialogTitle =
    action?.type === "role"
      ? "Confirmar cambio de rol"
      : action?.type === "activate"
        ? "¿Activar usuario?"
        : "¿Desactivar usuario?";

  const description =
    action?.type === "role"
      ? `Confirma el cambio de rol para ${displayName} (${user?.email ?? "correo no disponible"}).`
      : action?.type === "activate"
        ? `Esto reactivará el acceso de ${displayName} (${user?.email ?? "correo no disponible"}). Su rol de ${roleLabel(user?.role)} se conservará.`
        : `Esto desactivará el acceso de ${displayName} (${user?.email ?? "correo no disponible"}). Su rol de ${roleLabel(user?.role)} se conservará y el registro no se eliminará.`;

  const confirmLabel =
    action?.type === "role"
      ? "Confirmar cambio de rol"
      : action?.type === "activate"
        ? "Activar usuario"
        : "Desactivar usuario";

  return (
    <Dialog
      open={Boolean(open && user && action)}
      id="admin-user-access-dialog"
      title={dialogTitle}
      titleId="admin-user-access-title"
      className="admin-confirmation admin-user-access-dialog"
      initialFocusRef={cancelButtonRef}
      triggerRef={triggerRef}
      restoreFocusOnClose={false}
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      showClose={false}
      onClose={() => {
        if (!busy) onClose?.();
      }}
      onAfterClose={onAfterClose}
      aria-describedby={error ? "admin-user-access-copy admin-user-access-error" : "admin-user-access-copy"}
      aria-busy={busy ? "true" : undefined}
    >
      <p id="admin-user-access-copy">{description}</p>
      {action?.type === "role" ? (
        <dl className="admin-user-access__roles">
          <div>
            <dt>Rol actual</dt>
            <dd>{roleLabel(user?.role)}</dd>
          </div>
          <div>
            <dt>Nuevo rol</dt>
            <dd>{roleLabel(action.nextRole)}</dd>
          </div>
        </dl>
      ) : null}
      {error ? (
        <p
          id="admin-user-access-error"
          className="admin-message admin-message--error"
          role="alert"
          aria-live="polite"
        >
          {error}
        </p>
      ) : null}
      <div className="admin-confirmation__actions">
        <button
          ref={cancelButtonRef}
          type="button"
          className="admin-button admin-button--secondary"
          disabled={busy}
          onClick={onClose}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={
            action?.type === "role"
              ? "admin-button"
              : "admin-button admin-button--danger"
          }
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Guardando…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
