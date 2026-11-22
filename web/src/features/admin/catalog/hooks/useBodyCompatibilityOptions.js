import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../../auth/hooks/useAuth.js";
import { useRequestScope } from "../../../../shared/hooks/useRequestScope.js";
import { listBodyOptions } from "../api/catalogManagementApi.js";
import { mapCatalogError } from "../model/catalogMessages.js";
import {
  CATALOG_COMPONENT_TYPES,
  CATALOG_PAGE_SIZE,
} from "../model/catalogFields.js";

const EMPTY_ITEMS = Object.freeze([]);
const EMPTY_LABELS = Object.freeze({});

export function useBodyCompatibilityOptions({
  category = null,
  enabled = true,
  selectedCodes = EMPTY_ITEMS,
} = {}) {
  const { status: authStatus, user, canManageCatalog } = useAuth();
  const accountScope = `${authStatus}:${user?.id ?? "anonymous"}:${user?.role ?? "none"}`;
  const categoryIsValid = CATALOG_COMPONENT_TYPES.includes(category);
  const requestScope = `${accountScope}:body-options:${categoryIsValid ? category : "unselected"}`;
  const canRead =
    enabled &&
    categoryIsValid &&
    authStatus === "authenticated" &&
    canManageCatalog &&
    user?.id !== null &&
    user?.id !== undefined;
  const { beginRequest, endRequest } = useRequestScope(requestScope);
  const [queryState, setQueryState] = useState({
    scopeKey: null,
    search: "",
    page: 1,
  });
  const query =
    queryState.scopeKey === requestScope
      ? queryState
      : { scopeKey: requestScope, search: "", page: 1 };
  const [retryVersion, setRetryVersion] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [labelCache, setLabelCache] = useState({ accountScope: null, labels: EMPTY_LABELS });
  const requestRef = useRef(null);
  const activeTokenRef = useRef("");
  const selectedCodesRef = useRef(selectedCodes);
  const normalizedSelectedCodes = Array.isArray(selectedCodes) ? selectedCodes : EMPTY_ITEMS;
  const selectedCodeSet = useMemo(
    () => new Set(normalizedSelectedCodes),
    [normalizedSelectedCodes]
  );
  const requestToken = JSON.stringify([
    requestScope,
    query.page,
    query.search,
    retryVersion,
    canRead,
  ]);

  useLayoutEffect(() => {
    activeTokenRef.current = requestToken;
  }, [requestToken]);

  useLayoutEffect(() => {
    selectedCodesRef.current = normalizedSelectedCodes;
  }, [normalizedSelectedCodes]);

  useLayoutEffect(() => {
    setQueryState((current) =>
      current.scopeKey === requestScope
        ? current
        : { scopeKey: requestScope, search: "", page: 1 }
    );
  }, [requestScope]);

  useEffect(() => {
    requestRef.current?.abort();
    requestRef.current = null;

    if (!canRead) {
      setSnapshot(null);
      return undefined;
    }

    const request = beginRequest();
    const tokenAtStart = requestToken;
    const isCurrent = () =>
      request.isCurrent() && activeTokenRef.current === tokenAtStart;
    requestRef.current = request.controller;
    setSnapshot({ requestToken, status: "loading", data: null, errorMessage: "" });

    void listBodyOptions({
      page: query.page,
      pageSize: CATALOG_PAGE_SIZE,
      search: query.search,
      category,
      signal: request.signal,
    })
      .then((data) => {
        if (!isCurrent()) return;
        setSnapshot({ requestToken, status: "ready", data, errorMessage: "" });
        const selected = new Set(selectedCodesRef.current);
        setLabelCache((current) => {
          const labels =
            current.accountScope === accountScope ? { ...current.labels } : {};
          for (const option of data.items) {
            if (selected.has(option.code)) labels[option.code] = option.name;
          }
          return { accountScope, labels };
        });
      })
      .catch((error) => {
        if (!isCurrent()) return;
        setSnapshot({
          requestToken,
          status: "error",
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
    accountScope,
    beginRequest,
    canRead,
    category,
    endRequest,
    query.page,
    query.search,
    requestToken,
  ]);

  const snapshotIsCurrent = snapshot?.requestToken === requestToken;
  const data =
    snapshotIsCurrent && snapshot.status === "ready" ? snapshot.data : null;
  const options = data?.items ?? EMPTY_ITEMS;
  const status = !enabled
    ? "idle"
    : !categoryIsValid
      ? "idle"
      : !canRead
        ? "unavailable"
        : snapshotIsCurrent
          ? snapshot.status
          : "loading";
  const errorMessage = snapshotIsCurrent ? snapshot.errorMessage : "";

  useEffect(() => {
    setLabelCache((current) => {
      const labels =
        current.accountScope === accountScope ? { ...current.labels } : {};
      for (const code of Object.keys(labels)) {
        if (!selectedCodeSet.has(code)) delete labels[code];
      }
      for (const option of options) {
        if (selectedCodeSet.has(option.code)) labels[option.code] = option.name;
      }
      return { accountScope, labels };
    });
  }, [accountScope, options, selectedCodeSet]);

  const selectedLabels = useMemo(() => {
    if (labelCache.accountScope !== accountScope) return EMPTY_LABELS;
    return Object.fromEntries(
      Object.entries(labelCache.labels).filter(([code]) => selectedCodeSet.has(code))
    );
  }, [accountScope, labelCache, selectedCodeSet]);

  const rememberSelectedLabel = useCallback(
    (candidate) => {
      const option = options.find((entry) => entry.code === candidate?.code);
      if (!option) return;
      setLabelCache((current) => {
        const labels =
          current.accountScope === accountScope ? { ...current.labels } : {};
        labels[option.code] = option.name;
        return { accountScope, labels };
      });
    },
    [accountScope, options]
  );

  const onSearchChange = useCallback(
    (search) => {
      if (typeof search !== "string") return;
      setQueryState({ scopeKey: requestScope, search: search.slice(0, 100), page: 1 });
    },
    [requestScope]
  );

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / CATALOG_PAGE_SIZE));
  const onPageChange = useCallback(
    (page) => {
      if (!Number.isSafeInteger(page) || page < 1) return;
      setQueryState((current) => {
        const base =
          current.scopeKey === requestScope
            ? current
            : { scopeKey: requestScope, search: "", page: 1 };
        return { ...base, page: Math.min(page, pageCount) };
      });
    },
    [pageCount, requestScope]
  );

  const retry = useCallback(() => setRetryVersion((value) => value + 1), []);

  return {
    options,
    selectedLabels,
    rememberSelectedLabel,
    search: query.search,
    onSearchChange,
    page: data?.page ?? query.page,
    pageSize: data?.pageSize ?? CATALOG_PAGE_SIZE,
    total: data?.total ?? 0,
    pageCount,
    onPageChange,
    status,
    errorMessage:
      status === "unavailable"
        ? "No se pudo verificar el acceso a los cuerpos compatibles."
        : errorMessage,
    retry,
  };
}
