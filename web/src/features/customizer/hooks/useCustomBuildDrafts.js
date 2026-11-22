import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { listCustomBuildDrafts } from "../api/customizerApi.js";

const EMPTY_ITEMS = Object.freeze([]);

const isAbortError = (error) =>
  error?.name === "AbortError" || error?.code === "abort_error";

export const isCurrentDraftListRequest = (capturedRequestKey, currentRequestKey, signal) =>
  capturedRequestKey === currentRequestKey && !signal?.aborted;

const emptyState = (requestKey, page, pageSize) => ({
  requestKey,
  items: EMPTY_ITEMS,
  total: 0,
  page,
  pageSize,
  isLoading: false,
  error: null,
});

export function useCustomBuildDrafts({
  page: initialPage = 1,
  pageSize: initialPageSize = 24,
  enabled = true,
} = {}) {
  const { status: authStatus, user, isSubmitting } = useAuth();
  const ownerId = user?.id ?? null;
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const ownerKey = authStatus === "authenticated" && Boolean(ownerId)
    ? String(ownerId)
    : null;
  const requestKey = `${authStatus}:${ownerId ?? "anonymous"}:${isSubmitting ? "submitting" : "ready"}:${enabled ? "enabled" : "disabled"}:${page}:${pageSize}`;
  const requestKeyRef = useRef(requestKey);
  const generationRef = useRef(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState(() => emptyState(null, page, pageSize));
  requestKeyRef.current = requestKey;

  const canList = enabled && authStatus === "authenticated" && Boolean(ownerId) && !isSubmitting;

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const controller = new AbortController();
    const isCurrent = () =>
      generationRef.current === generation &&
      isCurrentDraftListRequest(requestKey, requestKeyRef.current, controller.signal);

    if (!canList) {
      setState(emptyState(requestKey, page, pageSize));
      return () => {
        controller.abort();
      };
    }

    setState({
      ...emptyState(requestKey, page, pageSize),
      isLoading: true,
    });

    listCustomBuildDrafts({ page, pageSize, signal: controller.signal })
      .then((result) => {
        if (!isCurrent()) return;
        const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setState({
          requestKey,
          ...result,
          isLoading: false,
          error: null,
        });
      })
      .catch((error) => {
        if (!isCurrent() || isAbortError(error)) return;
        setState({
          ...emptyState(requestKey, page, pageSize),
          error,
        });
      });

    return () => {
      controller.abort();
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [authStatus, canList, isSubmitting, ownerId, page, pageSize, reloadKey, requestKey]);

  const reload = useCallback(() => {
    setReloadKey((current) => current + 1);
  }, []);
  const changePage = useCallback((nextPage) => {
    setPage(nextPage);
  }, []);
  const changePageSize = useCallback((nextPageSize) => {
    setPageSize(nextPageSize);
    setPage(1);
  }, []);

  const stateMatchesRequest = state.requestKey === requestKey;
  const visibleState = stateMatchesRequest
    ? state
    : emptyState(requestKey, page, pageSize);

  return {
    items: canList ? visibleState.items : EMPTY_ITEMS,
    total: canList ? visibleState.total : 0,
    page,
    pageSize,
    ownerKey,
    setPage: changePage,
    setPageSize: changePageSize,
    isLoading: canList && (!stateMatchesRequest || visibleState.isLoading),
    error: canList && stateMatchesRequest ? visibleState.error : null,
    reload,
  };
}
