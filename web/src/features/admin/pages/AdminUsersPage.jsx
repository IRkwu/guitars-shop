import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { USER_ROLE_LABELS } from "../../auth/model/roles.js";
import { deactivateUser, listUsers, updateUser } from "../api/adminApi.js";
import { userAccessPatch } from "../model/userAccessActions.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import ResponsiveDataList from "../../../shared/ui/data/ResponsiveDataList.jsx";
import StatusBadge from "../../../shared/ui/data/StatusBadge.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import UserAccessDialog from "../components/UserAccessDialog.jsx";
import UserManagementDialog from "../components/UserManagementDialog.jsx";
import styles from "../styles/AdminRecords.module.css";

const userName = (userItem) => `${userItem.firstName} ${userItem.lastName}`.trim();

function UserStatus({ userItem }) {
  return (
    <StatusBadge
      className={styles.status}
      status={userItem.isActive ? "active" : "inactive"}
      label={userItem.isActive ? "Activo" : "Inactivo"}
    />
  );
}

const userColumns = Object.freeze([
  {
    key: "identity",
    label: "Usuario",
    priority: "primary",
    render: (userItem) => (
      <div className={styles.identity}>
        <strong>{userName(userItem)}</strong>
        <span className={styles.metadata}>{userItem.email}</span>
      </div>
    ),
  },
  {
    key: "role",
    label: "Rol",
    value: (userItem) => USER_ROLE_LABELS[userItem.role],
  },
  {
    key: "status",
    label: "Estado",
    render: (userItem) => <UserStatus userItem={userItem} />,
  },
]);

function renderUserCard(userItem, actions) {
  const initials = [userItem.firstName, userItem.lastName]
    .map((part) => Array.from(part.trim())[0])
    .join("")
    .toLocaleUpperCase("es-CL");

  return (
    <article className={styles.record}>
      <div className={styles.cardHeading}>
        <span className={styles.initials} aria-hidden="true">{initials}</span>
        <UserStatus userItem={userItem} />
      </div>
      <div className={styles.identity}>
        <h3>{userName(userItem)}</h3>
        <p className={styles.metadata}>{userItem.email}</p>
      </div>
      <div className={styles.cardFooter}>
        <div>
          <p className={styles.metadata}>Rol</p>
          <span>{USER_ROLE_LABELS[userItem.role]}</span>
        </div>
        {actions}
      </div>
    </article>
  );
}

const isFocusableAndVisible = (element) => {
  if (
    !element ||
    element === document.body ||
    element.isConnected === false ||
    element.disabled ||
    element.getAttribute?.("aria-disabled") === "true"
  ) {
    return false;
  }
  if (typeof window === "undefined") return false;
  const style = window.getComputedStyle(element);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    element.getClientRects().length > 0
  );
};

const userAccessErrorMessage = (error) => {
  const reason = error?.details?.reason;
  if (reason === "last_active_admin") {
    return "Debe permanecer al menos una cuenta con rol de administrador activo.";
  }
  if (reason === "self_modification") {
    return "No puedes cambiar el rol ni el acceso de tu propia cuenta.";
  }
  if (error?.status === 403 || error?.code === "permission_denied") {
    return "Ya no tienes permisos para gestionar usuarios. La solicitud no se aplicó.";
  }
  if (error?.code === "network_error" || error?.status === 0) {
    return "No pudimos conectar con el servicio. La solicitud no se confirmó; inténtalo nuevamente.";
  }
  return getFormErrorMessage(
    error,
    "No pudimos actualizar el acceso del usuario. Inténtalo nuevamente.",
  );
};

export default function AdminUsersPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey =
    authStatus + ":" + (user?.id ?? "anonymous") + ":" + (user?.role ?? "none");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [users, setUsers] = useState([]);
  const [usersScopeKey, setUsersScopeKey] = useState(null);
  const [loadStateScopeKey, setLoadStateScopeKey] = useState(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(24);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [managedUserId, setManagedUserId] = useState(null);
  const listRequestScope = JSON.stringify([scopeKey, page, pageSize, search]);
  const listRequestScopeRef = useRef(listRequestScope);
  listRequestScopeRef.current = listRequestScope;
  const actionScope = JSON.stringify([scopeKey, search]);
  const actionScopeRef = useRef(actionScope);
  actionScopeRef.current = actionScope;
  const actionRequestRef = useRef(null);
  const busyIdRef = useRef(null);
  const confirmationTriggerRef = useRef(null);
  const managementTriggerRef = useRef(null);
  const confirmationFocusTargetRef = useRef(null);
  const usersHeadingRef = useRef(null);
  const loadRequestRef = useRef(null);

  const isCurrentActionRequest = (request, requestScope) =>
    request.isCurrent() && actionScopeRef.current === requestScope;
  const isCurrentListRequest = (request, requestScope) =>
    request.isCurrent() && listRequestScopeRef.current === requestScope;

  useEffect(() => {
    setUsers([]);
    setUsersScopeKey(null);
    setTotal(0);
    setPage(1);
    setLoadStateScopeKey(null);
    setStatus("loading");
    setLoadError("");
  }, [scopeKey]);

  useEffect(() => {
    actionRequestRef.current?.abort();
    actionRequestRef.current = null;
    busyIdRef.current = null;
    setBusyId(null);
    setDialogError("");
    confirmationTriggerRef.current = null;
    confirmationFocusTargetRef.current = null;
    setConfirmation(null);
    setManagedUserId(null);
  }, [actionScope]);

  useEffect(() => {
    if (!confirmation) return;
    const currentUserItem = users.find(
      (userItem) => userItem.id === confirmation.user.id,
    );
    if (
      !currentUserItem ||
      currentUserItem.role !== confirmation.expectedRole ||
      currentUserItem.isActive !== confirmation.expectedIsActive
    ) {
      confirmationTriggerRef.current = null;
      confirmationFocusTargetRef.current = null;
      setConfirmation(null);
      setDialogError("");
    }
  }, [confirmation, users]);

  const loadUsers = useCallback(() => {
    loadRequestRef.current?.abort();
    const request = beginRequest();
    const requestScope = listRequestScope;
    const requestUsersScope = scopeKey;
    loadRequestRef.current = request.controller;
    setLoadStateScopeKey(requestUsersScope);
    setStatus("loading");
    setLoadError("");

    void listUsers({ page, limit: pageSize, search, signal: request.signal })
      .then((response) => {
        if (!isCurrentListRequest(request, requestScope)) return;
        setUsers(response.items);
        setUsersScopeKey(requestUsersScope);
        setTotal(response.total);
        setPageSize(response.pageSize);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!isCurrentListRequest(request, requestScope)) return;
        setLoadError(getFormErrorMessage(requestError, "No pudimos cargar los usuarios."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (
          isCurrentListRequest(request, requestScope) &&
          loadRequestRef.current === request.controller
        ) {
          loadRequestRef.current = null;
        }
      });
  }, [beginRequest, endRequest, listRequestScope, page, pageSize, scopeKey, search]);

  useEffect(() => {
    loadUsers();
    return () => loadRequestRef.current?.abort();
  }, [loadUsers]);

  const requestAccessChange = (userItem, action) => {
    if (busyIdRef.current !== null || String(userItem.id) === String(user?.id)) return;
    if (action.type === "role" && action.nextRole === userItem.role) return;
    confirmationTriggerRef.current = managementTriggerRef.current;
    confirmationFocusTargetRef.current = `${userItem.id}:manage`;
    setManagedUserId(null);
    setDialogError("");
    setConfirmation({
      action,
      user: userItem,
      requestScope: actionScope,
      actorId: user?.id,
      actorRole: user?.role,
      query: search,
      expectedRole: userItem.role,
      expectedIsActive: userItem.isActive,
    });
  };

  const cancelConfirmation = () => {
    if (busyIdRef.current !== null) return;
    setDialogError("");
    setConfirmation(null);
  };

  const restoreConfirmationFocus = () => {
    const trigger = confirmationTriggerRef.current;
    const focusTarget = confirmationFocusTargetRef.current;
    confirmationTriggerRef.current = null;
    confirmationFocusTargetRef.current = null;
    if (isFocusableAndVisible(trigger)) {
      trigger.focus();
      return;
    }
    if (focusTarget) {
      const matchingAction = Array.from(
        document.querySelectorAll("[data-admin-user-focus-target]"),
      ).find(
        (element) =>
          element.getAttribute("data-admin-user-focus-target") === focusTarget &&
          isFocusableAndVisible(element),
      );
      if (matchingAction) {
        matchingAction.focus();
        return;
      }
    }
    usersHeadingRef.current?.focus();
  };

  const confirmAccessChange = async () => {
    const selected = confirmation;
    if (!selected || busyIdRef.current !== null) return;
    const currentUserItem = users.find(
      (userItem) => userItem.id === selected.user.id,
    );
    if (
      selected.requestScope !== actionScopeRef.current ||
      selected.actorId !== user?.id ||
      selected.actorRole !== user?.role ||
      selected.query !== search ||
      !currentUserItem ||
      currentUserItem.role !== selected.expectedRole ||
      currentUserItem.isActive !== selected.expectedIsActive
    ) {
      confirmationTriggerRef.current = null;
      confirmationFocusTargetRef.current = null;
      setConfirmation(null);
      return;
    }

    const request = beginRequest();
    const targetId = selected.user.id;
    const displayName = `${selected.user.firstName} ${selected.user.lastName}`.trim();
    const requestScope = selected.requestScope;
    busyIdRef.current = targetId;
    actionRequestRef.current = request.controller;
    setBusyId(targetId);
    setDialogError("");

    try {
      if (selected.action.type === "deactivate") {
        await deactivateUser(targetId, request.signal);
        if (!isCurrentActionRequest(request, requestScope)) return;
        setUsers((current) => {
          if (!isCurrentActionRequest(request, requestScope)) return current;
          return current.map((userItem) =>
            userItem.id === targetId
              ? { ...userItem, isActive: false }
              : userItem,
          );
        });
        if (!isCurrentActionRequest(request, requestScope)) return;
        toast.success(`${displayName} ahora está inactivo.`);
      } else {
        const updatedUser = await updateUser(
          targetId,
          userAccessPatch(selected.action),
          request.signal,
        );
        if (!isCurrentActionRequest(request, requestScope)) return;

        const responseMatchesAction =
          updatedUser.id === targetId &&
          (selected.action.type === "role"
            ? updatedUser.role === selected.action.nextRole &&
              updatedUser.isActive === selected.expectedIsActive
            : selected.action.type === "activate" &&
              updatedUser.isActive &&
              updatedUser.role === selected.expectedRole);
        if (!responseMatchesAction) {
          setDialogError((current) =>
            isCurrentActionRequest(request, requestScope)
              ? "El servicio devolvió una respuesta no válida. No pudimos confirmar el cambio."
              : current,
          );
          return;
        }

        setUsers((current) => {
          if (!isCurrentActionRequest(request, requestScope)) return current;
          return current.map((userItem) =>
            userItem.id === targetId ? updatedUser : userItem,
          );
        });
        if (!isCurrentActionRequest(request, requestScope)) return;
        toast.success(
          selected.action.type === "role"
            ? `${displayName} ahora tiene el rol ${USER_ROLE_LABELS[updatedUser.role]}.`
            : `${displayName} volvió a tener acceso.`,
        );
      }

      if (!isCurrentActionRequest(request, requestScope)) return;
      setConfirmation((current) =>
        isCurrentActionRequest(request, requestScope) ? null : current,
      );
    } catch (requestError) {
      if (isCurrentActionRequest(request, requestScope)) {
        setDialogError((current) =>
          isCurrentActionRequest(request, requestScope)
            ? userAccessErrorMessage(requestError)
            : current,
        );
      }
    } finally {
      endRequest(request);
      if (actionRequestRef.current === request.controller) {
        actionRequestRef.current = null;
      }
      if (isCurrentActionRequest(request, requestScope)) {
        busyIdRef.current = null;
        setBusyId(null);
      }
    }
  };

  const hasCurrentUsersScope = usersScopeKey === scopeKey;
  const visibleUsers = hasCurrentUsersScope ? users : [];
  const managedUser = visibleUsers.find((userItem) => userItem.id === managedUserId);
  const visibleTotal = hasCurrentUsersScope ? total : 0;
  const hasCurrentLoadState = loadStateScopeKey === scopeKey;
  const visibleStatus = hasCurrentLoadState ? status : "loading";
  const visibleLoadError = hasCurrentLoadState ? loadError : "";
  const pageCount = visibleTotal === 0 ? 1 : Math.ceil(visibleTotal / pageSize);
  const listStatus =
    visibleStatus === "ready" && visibleUsers.length === 0
      ? search.trim()
        ? "no-results"
        : "empty"
      : visibleStatus;

  return (
    <>
      <section
        className="admin-panel"
        aria-labelledby="admin-users-title"
        aria-busy={visibleStatus === "loading" || busyId !== null ? "true" : undefined}
      >
        <div className={`admin-panel__heading ${styles.heading}`}>
          <h2 ref={usersHeadingRef} id="admin-users-title" tabIndex={-1}>Usuarios</h2>
          {visibleStatus === "ready" ? (
            <p className={styles.count}>{visibleTotal} {visibleTotal === 1 ? "usuario" : "usuarios"}</p>
          ) : null}
        </div>
        <form
          className={`admin-search ${styles.search}`}
          aria-label="Filtrar usuarios"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
          }}
        >
          <label htmlFor="admin-user-search">Buscar usuarios</label>
          <input
            id="admin-user-search"
            name="user-search"
            type="search"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nombre o correo…"
          />
          <button type="submit" className="admin-button">
            Buscar
          </button>
        </form>
        <ResponsiveDataList
          ariaLabel="Usuarios de administración"
          caption="Usuarios gestionados por administración"
          columns={userColumns}
          status={listStatus}
          rows={visibleUsers}
          rowKey="id"
          hasActiveFilters={Boolean(search.trim())}
          loadingMessage="Cargando usuarios…"
          emptyMessage="No hay usuarios disponibles."
          noResultsMessage="Ningún usuario coincide con esta búsqueda."
          errorMessage={visibleLoadError || "No pudimos cargar los usuarios."}
          onRetry={loadUsers}
          renderCard={renderUserCard}
          renderActions={(userItem) => (
            <button
              type="button"
              className="admin-button admin-button--secondary"
              data-admin-user-focus-target={`${userItem.id}:manage`}
              aria-haspopup="dialog"
              aria-label={`Gestionar acceso de ${userName(userItem)}`}
              disabled={busyId !== null}
              onClick={(event) => {
                managementTriggerRef.current = event.currentTarget;
                setManagedUserId(userItem.id);
              }}
            >
              Gestionar
            </button>
          )}
        />
        {pageCount > 1 ? (
          <PaginationControls
            page={page}
            pageCount={pageCount}
            label="Páginas de usuarios"
            className="admin-pagination"
            previousClassName="admin-button admin-button--secondary"
            nextClassName="admin-button admin-button--secondary"
            previousDisabled={page === 1}
            nextDisabled={page >= pageCount}
            onPrevious={() => setPage((current) => current - 1)}
            onNext={() => setPage((current) => current + 1)}
          />
        ) : null}
      </section>
      <UserManagementDialog
        userItem={managedUser}
        actorId={user?.id}
        busy={busyId !== null}
        onRequestChange={requestAccessChange}
        onClose={() => setManagedUserId(null)}
        triggerRef={managementTriggerRef}
        fallbackFocusRef={usersHeadingRef}
      />
      <UserAccessDialog
        open={Boolean(confirmation)}
        action={confirmation?.action}
        user={confirmation?.user}
        busy={busyId !== null}
        error={dialogError}
        onClose={cancelConfirmation}
        onAfterClose={restoreConfirmationFocus}
        onConfirm={() => void confirmAccessChange()}
        triggerRef={confirmationTriggerRef}
      />
    </>
  );
}
