import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "../../../auth/hooks/useAuth.js";
import { listInventory } from "../api/catalogManagementApi.js";
import { mapCatalogError } from "../model/catalogMessages.js";
import {
  normalizeCatalogQuery,
  serializeCatalogQuery,
} from "../model/catalogQuery.js";
import { CATALOG_PAGE_SIZE } from "../model/catalogFields.js";
import { useRequestScope } from "../../../../shared/hooks/useRequestScope.js";

const errorStatus = (error) => {
  if (error?.status === 401) return "unauthorized";
  if (error?.status === 403) return "forbidden";
  return "error";
};

export function useCatalogInventory(section, query) {
  const { status: authStatus, user, canManageCatalog } = useAuth();
  const accountScope = `${authStatus}:${user?.id ?? "anonymous"}:${user?.role ?? "none"}`;
  const scopeKey = `${accountScope}:${section}`;
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const normalizedQuery = useMemo(
    () => normalizeCatalogQuery(query, section),
    [query, section]
  );
  const queryKey = serializeCatalogQuery(normalizedQuery, section);
  const canRead =
    authStatus === "authenticated" && canManageCatalog && user?.id != null;
  const [retryVersion, setRetryVersion] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const requestRef = useRef(null);
  const activeTokenRef = useRef("");
  const requestToken = JSON.stringify([scopeKey, queryKey, retryVersion]);

  useLayoutEffect(() => {
    activeTokenRef.current = requestToken;
  }, [requestToken]);

  useEffect(() => {
    requestRef.current?.abort();

    if (!canRead) {
      setSnapshot({
        scopeKey,
        queryKey,
        retryVersion,
        status: "idle",
        data: null,
        errorMessage: "",
      });
      return undefined;
    }

    const request = beginRequest();
    const requestTokenAtStart = requestToken;
    const isCurrent = () =>
      request.isCurrent() && activeTokenRef.current === requestTokenAtStart;
    requestRef.current = request.controller;
    setSnapshot({
      scopeKey,
      queryKey,
      retryVersion,
      status: "loading",
      data: null,
      errorMessage: "",
    });

    void listInventory({ ...normalizedQuery, section, signal: request.signal })
      .then((data) => {
        if (!isCurrent()) return;
        setSnapshot({
          scopeKey,
          queryKey,
          retryVersion,
          status: "ready",
          data,
          errorMessage: "",
        });
      })
      .catch((error) => {
        if (!isCurrent()) return;
        setSnapshot({
          scopeKey,
          queryKey,
          retryVersion,
          status: errorStatus(error),
          data: null,
          errorMessage: mapCatalogError(error).message,
        });
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });

    return () => {
      request.controller.abort();
      endRequest(request);
      if (requestRef.current === request.controller) requestRef.current = null;
    };
  }, [
    beginRequest,
    canRead,
    endRequest,
    normalizedQuery,
    queryKey,
    requestToken,
    retryVersion,
    scopeKey,
    section,
  ]);

  const snapshotIsCurrent =
    snapshot?.scopeKey === scopeKey &&
    snapshot?.queryKey === queryKey &&
    snapshot?.retryVersion === retryVersion;
  const status = snapshotIsCurrent ? snapshot.status : canRead ? "loading" : "idle";
  const data = snapshotIsCurrent && snapshot.status === "ready" ? snapshot.data : null;
  const errorMessage = snapshotIsCurrent ? snapshot.errorMessage : "";
  const retry = useCallback(() => {
    setRetryVersion((current) => current + 1);
  }, []);

  return {
    status,
    items: data?.items ?? [],
    page: data?.page ?? normalizedQuery.page,
    pageSize: data?.pageSize ?? CATALOG_PAGE_SIZE,
    total: data?.total ?? 0,
    errorMessage,
    retry,
  };
}
