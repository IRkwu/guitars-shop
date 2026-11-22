import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { isStableCode } from "../../../shared/api/responseValidation.js";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import {
  addWishlistItem,
  loadAllWishlistItems,
  removeWishlistItem,
} from "../api/wishlistApi.js";

const WishlistContext = createContext(null);
const EMPTY_ITEMS = Object.freeze([]);

const isAbortError = (error) =>
  error?.name === "AbortError" || error?.code === "abort_error";

const isValidStableCode = (code) =>
  isStableCode(code);

const normalizeOptionalInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : null;

const normalizeOptionalString = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const normalizeOptimisticItem = (code, summary = {}) => {
  const displayName =
    typeof summary.displayName === "string" && summary.displayName.trim()
      ? summary.displayName.trim()
      : typeof summary.display_name === "string" && summary.display_name.trim()
        ? summary.display_name.trim()
        : typeof summary.name === "string" && summary.name.trim()
          ? summary.name.trim()
          : typeof summary.model === "string" && summary.model.trim()
            ? summary.model.trim()
            : code;
  const stock = normalizeOptionalInteger(
    Number.isSafeInteger(summary.stock) ? summary.stock : summary.stockAvailable
  );
  const salePriceClp = normalizeOptionalInteger(
    Number.isSafeInteger(summary.salePriceClp) ? summary.salePriceClp : summary.priceClp
  );
  const imageUrl =
    typeof summary.imageUrl === "string" && summary.imageUrl.trim()
      ? summary.imageUrl.trim()
      : typeof summary.image_link === "string" && summary.image_link.trim()
        ? summary.image_link.trim()
        : null;
  const brand = normalizeOptionalString(summary.brand);
  const model = normalizeOptionalString(summary.model);

  return Object.freeze({
    available:
      summary.available === true ||
      (summary.available !== false && stock !== null && stock > 0),
    brand,
    code,
    displayName,
    imageUrl,
    model,
    salePriceClp,
    stock,
  });
};

const freezeItems = (items) => Object.freeze([...items]);

const getMutationErrorMessage = (error) =>
  presentError(error, "No pudimos actualizar tus favoritos.", "wishlist");

export function WishlistProvider({ children }) {
  const { status: authStatus, user, isSubmitting } = useAuth();
  const ownerId = user?.id ?? null;
  const isAuthenticatedScope = authStatus === "authenticated" && Boolean(ownerId);
  const canUseWishlist = isAuthenticatedScope && !isSubmitting;
  const scopeKey = canUseWishlist ? String(ownerId) : null;

  const [items, setItems] = useState(EMPTY_ITEMS);
  const [status, setStatus] = useState("inactive");
  const [error, setError] = useState(null);
  const [mutations, setMutations] = useState({});
  const [mutationErrors, setMutationErrors] = useState({});
  const itemsRef = useRef(items);
  const scopeRef = useRef({ canUseWishlist, scopeKey });
  const dataScopeRef = useRef(null);
  const scopeGenerationRef = useRef(0);
  const requestGenerationRef = useRef(0);
  const requestControllerRef = useRef(null);
  const mutationSequenceRef = useRef(0);
  const mutationRevisionRef = useRef(0);
  const mutationRef = useRef(new Map());
  const reconciliationRequestedRef = useRef(false);

  scopeRef.current = { canUseWishlist, scopeKey };
  const hasCurrentScopeData =
    canUseWishlist && dataScopeRef.current === scopeKey;
  const visibleItems = hasCurrentScopeData ? items : EMPTY_ITEMS;
  const visibleStatus = canUseWishlist
    ? hasCurrentScopeData
      ? status
      : "loading"
    : "inactive";
  const visibleError = hasCurrentScopeData ? error : null;
  itemsRef.current = visibleItems;

  const loadWishlist = useCallback(async ({ reason = "manual" } = {}) => {
    const scopeAtStart = scopeRef.current;
    if (!scopeAtStart.canUseWishlist || mutationRef.current.size > 0) {
      return false;
    }

    const requestGeneration = requestGenerationRef.current + 1;
    const scopeGeneration = scopeGenerationRef.current;
    const mutationRevision = mutationRevisionRef.current;
    requestGenerationRef.current = requestGeneration;
    requestControllerRef.current?.abort();

    const controller = new AbortController();
    requestControllerRef.current = controller;
    dataScopeRef.current = scopeAtStart.scopeKey;
    setStatus("loading");
    setError(null);

    const isCurrentRequest = () =>
      requestGeneration === requestGenerationRef.current &&
      scopeGeneration === scopeGenerationRef.current &&
      mutationRevision === mutationRevisionRef.current &&
      mutationRef.current.size === 0 &&
      scopeRef.current.canUseWishlist &&
      scopeRef.current.scopeKey === scopeAtStart.scopeKey &&
      !controller.signal.aborted;

    try {
      const nextItems = await loadAllWishlistItems(controller.signal);
      if (!isCurrentRequest()) return false;
      setItems(nextItems);
      setStatus("success");
      setError(null);
      return true;
    } catch (loadError) {
      if (isAbortError(loadError) || !isCurrentRequest()) return false;
      if (reason !== "mutation-error") {
        setItems(EMPTY_ITEMS);
      }
      setStatus("error");
      setError(loadError);
      return false;
    } finally {
      if (requestControllerRef.current === controller) {
        requestControllerRef.current = null;
      }
    }
  }, []);

  const reconcileAfterMutations = useCallback(() => {
    if (!reconciliationRequestedRef.current) return;
    if (mutationRef.current.size > 0) return;
    if (!scopeRef.current.canUseWishlist) {
      reconciliationRequestedRef.current = false;
      return;
    }

    reconciliationRequestedRef.current = false;
    void loadWishlist({ reason: "mutation-error" });
  }, [loadWishlist]);

  useEffect(() => {
    scopeGenerationRef.current += 1;
    requestGenerationRef.current += 1;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    reconciliationRequestedRef.current = false;

    for (const mutation of mutationRef.current.values()) {
      mutation.controller.abort();
    }
    mutationRef.current.clear();
    mutationRevisionRef.current += 1;
    setMutations({});
    setMutationErrors({});

    dataScopeRef.current = null;
    setItems(EMPTY_ITEMS);
    setError(null);
    setStatus(canUseWishlist ? "loading" : "inactive");

    if (!canUseWishlist) return undefined;

    void loadWishlist({ reason: "scope-change" });
    const activeMutations = mutationRef.current;
    return () => {
      scopeGenerationRef.current += 1;
      requestGenerationRef.current += 1;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      reconciliationRequestedRef.current = false;
      for (const mutation of activeMutations.values()) {
        mutation.controller.abort();
      }
      activeMutations.clear();
      mutationRevisionRef.current += 1;
    };
  }, [canUseWishlist, loadWishlist, scopeKey]);

  const isCurrentMutation = useCallback((code, mutation) => {
    const activeMutation = mutationRef.current.get(code);
    return (
      activeMutation?.id === mutation.id &&
      mutation.scopeGeneration === scopeGenerationRef.current &&
      scopeRef.current.canUseWishlist &&
      scopeRef.current.scopeKey === mutation.scopeKey &&
      !mutation.controller.signal.aborted
    );
  }, []);

  const clearMutation = useCallback((code, mutation) => {
    if (mutationRef.current.get(code)?.id !== mutation.id) return false;
    mutationRef.current.delete(code);
    mutationRevisionRef.current += 1;
    setMutations((current) => {
      if (!current[code]) return current;
      const next = { ...current };
      delete next[code];
      return next;
    });
    return true;
  }, []);

  const toggleWishlist = useCallback(
    async (code, optimisticSummary) => {
      if (!isValidStableCode(code)) {
        return { success: false, reason: "invalid_code" };
      }

      const scopeAtStart = scopeRef.current;
      if (!scopeAtStart.canUseWishlist || visibleStatus !== "success") {
        return { success: false, reason: "wishlist_not_ready" };
      }
      if (mutationRef.current.has(code)) {
        return { success: false, reason: "mutation_in_progress" };
      }

      requestGenerationRef.current += 1;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      mutationRevisionRef.current += 1;

      const previousItem = itemsRef.current.find((item) => item.code === code) ?? null;
      const shouldRemove = Boolean(previousItem);
      const mutation = {
        controller: new AbortController(),
        id: mutationSequenceRef.current + 1,
        scopeGeneration: scopeGenerationRef.current,
        scopeKey: scopeAtStart.scopeKey,
      };
      mutationSequenceRef.current = mutation.id;
      mutationRef.current.set(code, mutation);
      setMutations((current) => ({ ...current, [code]: true }));
      setMutationErrors((current) => {
        if (!current[code]) return current;
        const next = { ...current };
        delete next[code];
        return next;
      });

      if (shouldRemove) {
        setItems((current) => freezeItems(current.filter((item) => item.code !== code)));
      } else {
        const optimisticItem = normalizeOptimisticItem(code, optimisticSummary);
        setItems((current) =>
          current.some((item) => item.code === code)
            ? current
            : freezeItems([...current, optimisticItem])
        );
      }

      try {
        if (shouldRemove) {
          await removeWishlistItem(code, mutation.controller.signal);
        } else {
          const createdItem = await addWishlistItem(code, mutation.controller.signal);
          if (isCurrentMutation(code, mutation)) {
            setItems((current) =>
              freezeItems([
                ...current.filter((item) => item.code !== code),
                createdItem,
              ])
            );
          }
        }

        if (!isCurrentMutation(code, mutation)) {
          return { success: false, reason: "stale_mutation" };
        }

        setError(null);
        setMutationErrors((current) => {
          if (!current[code]) return current;
          const next = { ...current };
          delete next[code];
          return next;
        });
        toast.success(shouldRemove ? "Quitado de favoritos." : "Agregado a favoritos.");
        return { success: true };
      } catch (mutationError) {
        if (!isCurrentMutation(code, mutation)) {
          return { success: false, reason: "stale_mutation" };
        }

        setItems((current) => {
          if (shouldRemove) {
            return current.some((item) => item.code === code)
              ? current
              : freezeItems([...current, previousItem]);
          }
          return freezeItems(current.filter((item) => item.code !== code));
        });
        setMutationErrors((current) => ({
          ...current,
          [code]: getMutationErrorMessage(mutationError),
        }));
        reconciliationRequestedRef.current = true;
        toast.error(getMutationErrorMessage(mutationError));
        return { success: false, reason: "request_failed", error: mutationError };
      } finally {
        const wasCleared = clearMutation(code, mutation);
        if (wasCleared) {
          reconcileAfterMutations();
        }
      }
    },
    [clearMutation, isCurrentMutation, reconcileAfterMutations, visibleStatus]
  );

  const isInWishlist = useCallback(
    (code) => isValidStableCode(code) && visibleItems.some((item) => item.code === code),
    [visibleItems]
  );

  const isMutating = useCallback((code) => Boolean(mutations[code]), [mutations]);
  const getMutationError = useCallback(
    (code) => (isValidStableCode(code) ? mutationErrors[code] ?? "" : ""),
    [mutationErrors],
  );

  const reload = useCallback(() => loadWishlist({ reason: "manual" }), [loadWishlist]);

  const value = useMemo(
    () => ({
      error: visibleError,
      getMutationError,
      isInWishlist,
      isMutating,
      items: visibleItems,
      reload,
      status: visibleStatus,
      toggleWishlist,
    }),
    [
      isInWishlist,
      isMutating,
      getMutationError,
      reload,
      toggleWishlist,
      visibleError,
      visibleItems,
      visibleStatus,
    ]
  );

  return createElement(WishlistContext.Provider, { value }, children);
}

export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) {
    throw new Error("useWishlist must be used within a WishlistProvider.");
  }
  return context;
}
