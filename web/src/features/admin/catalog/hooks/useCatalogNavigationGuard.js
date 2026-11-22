import { useCallback, useEffect, useRef } from "react";
import { useBeforeUnload, useBlocker, useLocation } from "react-router-dom";
import { useAuth } from "../../../auth/hooks/useAuth.js";

const locationKey = (location) =>
  `${location.pathname}${location.search}${location.hash}`;

const targetLocationKey = (destination) => {
  if (typeof destination !== "string") return null;
  try {
    const target = new URL(destination, "http://catalog.local");
    if (target.origin !== "http://catalog.local") return null;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
};

export function useCatalogNavigationGuard(isDirty) {
  const { status, user, canManageCatalog } = useAuth();
  const location = useLocation();
  const currentLocationKey = locationKey(location);
  const accountScope = `${status}:${user?.id ?? "anonymous"}:${user?.role ?? "none"}`;
  const mayBlock =
    isDirty &&
    status === "authenticated" &&
    canManageCatalog &&
    user?.id !== null &&
    user?.id !== undefined;
  const mayBlockRef = useRef(mayBlock);
  const allowedDestinationRef = useRef(null);
  const accountScopeRef = useRef(accountScope);
  const currentLocationRef = useRef(currentLocationKey);
  mayBlockRef.current = mayBlock;
  if (accountScopeRef.current !== accountScope) {
    accountScopeRef.current = accountScope;
    allowedDestinationRef.current = null;
  }
  if (currentLocationRef.current !== currentLocationKey) {
    currentLocationRef.current = currentLocationKey;
    allowedDestinationRef.current = null;
  }

  const blocker = useBlocker(
    useCallback(({ currentLocation, nextLocation, historyAction }) => {
      const allowance = allowedDestinationRef.current;
      allowedDestinationRef.current = null;
      const currentKey = locationKey(currentLocation);
      const nextKey = locationKey(nextLocation);
      if (
        allowance &&
        (historyAction === "PUSH" || historyAction === "REPLACE") &&
        allowance.accountScope === accountScopeRef.current &&
        allowance.source === currentKey &&
        allowance.destination === nextKey
      ) {
        return false;
      }
      return mayBlockRef.current;
    }, [])
  );

  const beforeUnload = useCallback((event) => {
    if (!mayBlockRef.current) return;
    event.preventDefault();
    event.returnValue = "";
  }, []);

  useBeforeUnload(beforeUnload);

  useEffect(() => {
    if (!mayBlock && blocker.state === "blocked") blocker.reset();
    if (status !== "authenticated" || !canManageCatalog || user?.id == null) {
      allowedDestinationRef.current = null;
    }
  }, [blocker, canManageCatalog, mayBlock, status, user?.id]);

  const allowNextNavigation = useCallback(
    (destination) => {
      const targetKey = targetLocationKey(destination);
      const targetPath = targetKey?.split(/[?#]/u, 1)[0] ?? null;
      const sourceRoute = /^\/admin\/(guitars|components)\/new$/u.exec(
        location.pathname
      );
      const target = targetPath
        ? /^\/admin\/(guitars|components)\/drafts\/([0-9a-f-]{36})$/iu.exec(
            targetPath
          )
        : null;
      if (
        status !== "authenticated" ||
        !canManageCatalog ||
        user?.id == null ||
        !sourceRoute ||
        !target ||
        sourceRoute[1] !== target[1]
      ) {
        return () => {};
      }

      const allowance = {
        source: currentLocationKey,
        destination: targetKey,
        accountScope,
      };
      allowedDestinationRef.current = allowance;
      return () => {
        if (allowedDestinationRef.current === allowance) {
          allowedDestinationRef.current = null;
        }
      };
    },
    [accountScope, canManageCatalog, currentLocationKey, location.pathname, status, user?.id]
  );

  return { blocker, allowNextNavigation };
}
