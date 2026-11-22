import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppError } from "../../../shared/errors/AppError.js";
import { AuthContext } from "./AuthContextValue.js";
import {
  advanceAuthEpoch,
  getAuthEpoch,
  isCurrentAuthEpoch,
  registerUnauthorizedHandler,
} from "../../../shared/api/unauthorized.js";
import { registerAuthorizationHandler } from "../../../shared/api/authorization.js";
import { clearCsrfToken, setCsrfToken } from "../../../shared/api/csrf.js";
import { isKnownUserRole, permissionsForRole } from "../model/roles.js";
import { authApi } from "../api/authApi.js";

const isAbortedError = (error) =>
  error instanceof AppError && error.code === "abort_error";

const SESSION_USER_FIELDS = ["id", "first_name", "last_name", "role"];

const hasOwn = (value, key) =>
  Object.prototype.hasOwnProperty.call(value, key);

const createInvalidSessionResponseError = () =>
  new AppError({
    code: "invalid_response",
    message: "The session response was invalid.",
  });

const normalizeSessionUser = (sessionUser) => ({
  id: sessionUser?.id == null ? null : String(sessionUser.id),
  first_name: typeof sessionUser?.first_name === "string" ? sessionUser.first_name : "",
  last_name: typeof sessionUser?.last_name === "string" ? sessionUser.last_name : "",
  role: typeof sessionUser?.role === "string" ? sessionUser.role : "",
});

const normalizeSessionRead = (session) => {
  if (
    !session ||
    typeof session !== "object" ||
    Array.isArray(session) ||
    !hasOwn(session, "user") ||
    !session.user ||
    typeof session.user !== "object" ||
    Array.isArray(session.user) ||
    !hasOwn(session.user, "id") ||
    !hasOwn(session.user, "first_name") ||
    !hasOwn(session.user, "last_name") ||
    !hasOwn(session.user, "role") ||
    !hasOwn(session, "csrf_token")
  ) {
    throw createInvalidSessionResponseError();
  }

  const { id, first_name: firstName, last_name: lastName, role } = session.user;
  const csrfToken = session.csrf_token;
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof firstName !== "string" ||
    !firstName.trim() ||
    typeof lastName !== "string" ||
    !lastName.trim() ||
    !isKnownUserRole(role) ||
    typeof csrfToken !== "string" ||
    !csrfToken.trim()
  ) {
    throw createInvalidSessionResponseError();
  }

  return {
    user: {
      id: String(id),
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      role,
    },
    csrf_token: csrfToken.trim(),
  };
};

const areSessionUsersEqual = (leftUser, rightUser) => {
  if (leftUser === rightUser) return true;
  if (!leftUser || !rightUser) return false;

  const left = normalizeSessionUser(leftUser);
  const right = normalizeSessionUser(rightUser);
  return SESSION_USER_FIELDS.every((field) => left[field] === right[field]);
};

const createAuthOperationInProgressError = (
  message = "Another authentication operation is already in progress."
) =>
  new AppError({
    code: "auth_operation_in_progress",
    message,
  });

const normalizeAuthError = (error) => {
  if (error instanceof AppError) return error;

  return new AppError({
    code: "unknown_error",
    message: error instanceof Error && error.message ? error.message : "Authentication failed.",
    cause: error,
  });
};

const isUnavailableAuthError = (error) =>
  error.code === "invalid_response" ||
  error.status === 0 ||
  error.code === "network_error" ||
  error.status >= 500;

const isClientAuthError = (error) => error.status >= 400 && error.status < 500;

const linkAbortSignal = (externalSignal) => {
  const controller = new AbortController();
  let cleanup = () => undefined;

  if (externalSignal) {
    const abort = () => controller.abort();
    if (externalSignal.aborted) {
      abort();
    } else {
      externalSignal.addEventListener("abort", abort, { once: true });
      cleanup = () => externalSignal.removeEventListener("abort", abort);
    }
  }

  return { controller, cleanup };
};

export function AuthProvider({ children }) {
  const [status, setStatus] = useState("checking");
  const [user, setUser] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [operation, setOperation] = useState(null);
  const userRef = useRef(null);
  const statusRef = useRef("checking");
  const authGenerationRef = useRef(0);
  const operationRef = useRef(0);
  const activeOperationRef = useRef(null);
  const activeAuthControllerRef = useRef(null);
  const authorizationRefreshRef = useRef(null);

  const setAuthStatus = useCallback((nextStatus) => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const setSessionUser = useCallback((nextUser) => {
    const normalizedUser = nextUser ? normalizeSessionUser(nextUser) : null;
    const stableUser =
      normalizedUser && userRef.current && areSessionUsersEqual(userRef.current, normalizedUser)
        ? userRef.current
        : normalizedUser;

    userRef.current = stableUser;
    setUser((previousUser) => (previousUser === stableUser ? previousUser : stableUser));
    return stableUser;
  }, []);

  const beginOperation = useCallback((kind, externalSignal) => {
    if (activeOperationRef.current) {
      throw createAuthOperationInProgressError();
    }

    const { controller, cleanup } = linkAbortSignal(externalSignal);
    const operationId = operationRef.current + 1;
    operationRef.current = operationId;
    activeOperationRef.current = {
      kind,
      operationId,
      authGeneration: authGenerationRef.current,
      authEpoch: getAuthEpoch(),
      controller,
      cleanup,
    };
    activeAuthControllerRef.current = controller;
    setOperation(kind);
    setIsSubmitting(true);
    return { operationId, signal: controller.signal };
  }, []);

  const isCurrentOperation = useCallback(
    (operationId) =>
      operationRef.current === operationId &&
      activeOperationRef.current?.operationId === operationId &&
      activeOperationRef.current.authGeneration === authGenerationRef.current &&
      activeOperationRef.current.authEpoch === getAuthEpoch(),
    []
  );

  const finishOperation = useCallback((operationId) => {
    const activeOperation = activeOperationRef.current;
    if (!activeOperation || activeOperation.operationId !== operationId) return;

    activeOperation.cleanup();
    if (activeAuthControllerRef.current === activeOperation.controller) {
      activeAuthControllerRef.current = null;
    }
    activeOperationRef.current = null;
    setOperation(null);
    setIsSubmitting(false);
  }, []);

  const cancelActiveAuthOperation = useCallback(() => {
    authGenerationRef.current += 1;
    const activeOperation = activeOperationRef.current;
    if (activeOperation) {
      activeOperation.cleanup();
      activeOperation.controller?.abort();
      activeOperationRef.current = null;
    }
    activeAuthControllerRef.current?.abort();
    activeAuthControllerRef.current = null;
    setOperation(null);
    setIsSubmitting(false);
  }, []);

  const restorePreviousIdentity = useCallback(
    (previousUser, previousStatus) => {
      setSessionUser(previousUser);
      if (previousUser) {
        setAuthStatus(previousStatus === "unavailable" ? "unavailable" : "authenticated");
      } else {
        setAuthStatus("anonymous");
      }
    },
    [setAuthStatus, setSessionUser]
  );

  const restoreVerifiedIdentity = useCallback(
    (previousUser) => {
      if (previousUser) {
        setSessionUser(previousUser);
        setAuthStatus("authenticated");
      } else {
        setSessionUser(null);
        setAuthStatus("anonymous");
      }
    },
    [setAuthStatus, setSessionUser]
  );

  const commitAuthenticatedIdentity = useCallback(
    (nextUser, forceEpoch = false) => {
      const previousUser = userRef.current;
      const committedUser = setSessionUser(nextUser);
      if (forceEpoch || !areSessionUsersEqual(previousUser, committedUser)) {
        advanceAuthEpoch();
      }
      setAuthStatus("authenticated");
      return committedUser;
    },
    [setAuthStatus, setSessionUser]
  );

  const invalidateSession = useCallback(
    (capturedEpoch = null) => {
      if (capturedEpoch !== null && capturedEpoch !== getAuthEpoch()) return false;

      clearCsrfToken();
      advanceAuthEpoch();
      cancelActiveAuthOperation();
      setSessionUser(null);
      setAuthStatus("anonymous");
      return true;
    },
    [cancelActiveAuthOperation, setAuthStatus, setSessionUser]
  );

  const invalidateFromUnauthorized = useCallback(
    (capturedEpoch) => {
      invalidateSession(capturedEpoch);
    },
    [invalidateSession]
  );

  const beginInitialOperation = useCallback((release) => {
    const operationId = operationRef.current + 1;
    operationRef.current = operationId;
    activeOperationRef.current = {
      kind: "initial_refresh",
      operationId,
      authGeneration: authGenerationRef.current,
      authEpoch: getAuthEpoch(),
      controller: null,
      cleanup: release,
    };
    setOperation("refresh");
    setIsSubmitting(true);
    return operationId;
  }, []);

  const completeSessionOperation = useCallback(
    async ({ operationId, previousUser, previousStatus, readSession }) => {
      try {
        const session = await readSession();
        const normalizedSession = normalizeSessionRead(session);
        if (!isCurrentOperation(operationId)) {
          throw createAuthOperationInProgressError("The authentication operation was superseded.");
        }

        setCsrfToken(normalizedSession.csrf_token);
        return commitAuthenticatedIdentity(normalizedSession.user);
      } catch (rawError) {
        const error = normalizeAuthError(rawError);

        if (!isCurrentOperation(operationId)) {
          throw error;
        }

        if (isAbortedError(error)) {
          restorePreviousIdentity(previousUser, previousStatus);
          throw error;
        }

        if (error.status === 401) {
          invalidateSession();
        } else if (isUnavailableAuthError(error)) {
          setSessionUser(previousUser);
          setAuthStatus("unavailable");
        } else if (isClientAuthError(error)) {
          restoreVerifiedIdentity(previousUser);
        } else {
          setSessionUser(previousUser);
          setAuthStatus("unavailable");
        }

        throw error;
      } finally {
        finishOperation(operationId);
      }
    },
    [
      finishOperation,
      commitAuthenticatedIdentity,
      invalidateSession,
      isCurrentOperation,
      restorePreviousIdentity,
      restoreVerifiedIdentity,
      setAuthStatus,
      setSessionUser,
    ]
  );

  const refreshSession = useCallback(
    async (externalSignal) => {
      const operation = beginOperation("refresh", externalSignal);
      const { operationId, signal } = operation;
      const previousUser = userRef.current;
      const previousStatus = statusRef.current;
      setAuthStatus("checking");

      return completeSessionOperation({
        operationId,
        previousUser,
        previousStatus,
        readSession: () => authApi.readSession(signal),
      });
    },
    [beginOperation, completeSessionOperation, setAuthStatus]
  );

  const refreshSessionAfterAuthorizationDenied = useCallback(
    (capturedAuthEpoch) => {
      if (!isCurrentAuthEpoch(capturedAuthEpoch)) return Promise.resolve(false);

      const activeRefresh = authorizationRefreshRef.current;
      if (activeRefresh?.authEpoch === capturedAuthEpoch) return activeRefresh.promise;
      if (activeOperationRef.current) return Promise.resolve(false);

      const promise = Promise.resolve()
        .then(() => {
          if (
            !isCurrentAuthEpoch(capturedAuthEpoch) ||
            activeOperationRef.current
          ) {
            return false;
          }
          return refreshSession().then(
            () => true,
            () => {
              if (
                isCurrentAuthEpoch(capturedAuthEpoch) &&
                !activeOperationRef.current &&
                statusRef.current !== "anonymous"
              ) {
                setAuthStatus("unavailable");
              }
              return false;
            }
          );
        })
        .finally(() => {
          if (authorizationRefreshRef.current?.promise === promise) {
            authorizationRefreshRef.current = null;
          }
        });

      authorizationRefreshRef.current = {
        authEpoch: capturedAuthEpoch,
        promise,
      };
      return promise;
    },
    [refreshSession, setAuthStatus]
  );

  const login = useCallback(
    async (email, password, externalSignal) => {
      const previousUser = userRef.current;
      const previousStatus = statusRef.current;
      const operation = beginOperation("login", externalSignal);
      const { operationId, signal } = operation;
      setAuthStatus("checking");

      try {
        const session = await authApi.createSession({ email, password }, signal);
        const normalizedSession = normalizeSessionRead(session);
        if (!isCurrentOperation(operationId)) {
          throw createAuthOperationInProgressError("The authentication operation was superseded.");
        }

        setCsrfToken(normalizedSession.csrf_token);
        return commitAuthenticatedIdentity(normalizedSession.user, true);
      } catch (rawError) {
        const error = normalizeAuthError(rawError);

        if (!isCurrentOperation(operationId)) {
          throw error;
        }

        if (isAbortedError(error)) {
          restorePreviousIdentity(previousUser, previousStatus);
          throw error;
        }

        if (isClientAuthError(error)) {
          restoreVerifiedIdentity(previousUser);
        } else if (isUnavailableAuthError(error)) {
          setSessionUser(previousUser);
          setAuthStatus("unavailable");
        } else {
          setSessionUser(previousUser);
          setAuthStatus(previousUser ? "authenticated" : "anonymous");
        }

        throw error;
      } finally {
        finishOperation(operationId);
      }
    },
    [
      beginOperation,
      commitAuthenticatedIdentity,
      finishOperation,
      isCurrentOperation,
      restorePreviousIdentity,
      restoreVerifiedIdentity,
      setAuthStatus,
      setSessionUser,
    ]
  );

  const logout = useCallback(
    async (externalSignal) => {
      const previousUser = userRef.current;
      const previousStatus = statusRef.current;
      const operation = beginOperation("logout", externalSignal);
      const { operationId, signal } = operation;

      setAuthStatus("checking");

      try {
        await authApi.deleteSession(signal);
        if (!isCurrentOperation(operationId)) {
          throw createAuthOperationInProgressError("The authentication operation was superseded.");
        }

        invalidateSession();
        return { success: true };
      } catch (rawError) {
        const error = normalizeAuthError(rawError);

        if (isAbortedError(error)) {
          if (isCurrentOperation(operationId)) {
            restorePreviousIdentity(previousUser, previousStatus);
          }
          throw error;
        }

        if (!isCurrentOperation(operationId)) {
          if (error.status === 401 && statusRef.current === "anonymous" && !userRef.current) {
            return { success: true };
          }
          throw error;
        }

        if (error.status === 401) {
          invalidateSession();
          return { success: true };
        }

        if (isClientAuthError(error)) {
          restoreVerifiedIdentity(previousUser);
        } else if (isUnavailableAuthError(error)) {
          setSessionUser(previousUser);
          setAuthStatus("unavailable");
        } else {
          setSessionUser(previousUser);
          setAuthStatus("unavailable");
        }
        throw error;
      } finally {
        finishOperation(operationId);
      }
    },
    [
      beginOperation,
      finishOperation,
      invalidateSession,
      isCurrentOperation,
      restorePreviousIdentity,
      restoreVerifiedIdentity,
      setAuthStatus,
      setSessionUser,
    ]
  );

  useEffect(() => registerUnauthorizedHandler(invalidateFromUnauthorized), [
    invalidateFromUnauthorized,
  ]);

  useEffect(
    () => registerAuthorizationHandler(refreshSessionAfterAuthorizationDenied),
    [refreshSessionAfterAuthorizationDenied]
  );

  useEffect(() => {
    const subscription = authApi.acquireInitialSession();
    const previousUser = userRef.current;
    const previousStatus = statusRef.current;
    const operationId = beginInitialOperation(subscription.release);
    setAuthStatus("checking");

    void completeSessionOperation({
      operationId,
      previousUser,
      previousStatus,
      readSession: () => subscription.promise,
    }).catch(() => undefined);

    return () => {
      subscription.release();
      if (
        activeOperationRef.current?.kind === "initial_refresh" &&
        activeOperationRef.current.operationId === operationId
      ) {
        cancelActiveAuthOperation();
      }
    };
  }, [
    beginInitialOperation,
    cancelActiveAuthOperation,
    completeSessionOperation,
    setAuthStatus,
  ]);

  useEffect(
    () => () => {
      cancelActiveAuthOperation();
    },
    [cancelActiveAuthOperation]
  );

  const permissions = useMemo(() => permissionsForRole(user?.role), [user?.role]);
  const value = useMemo(
    () => ({
      ...permissions,
      permissionsForRole,
      status,
      user,
      isAdmin: user?.role === "admin",
      isSubmitting,
      operation,
      login,
      logout,
      refreshSession,
    }),
    [isSubmitting, login, logout, operation, permissions, refreshSession, status, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
