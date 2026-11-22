import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "react-toastify";
import { loadAllCatalogItems } from "../../catalog/hooks/useCatalog.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { CartContext } from "./CartContextValue.js";
import {
  cartReducer,
  getLineKey,
  hasExplicitlyUnavailableItems,
  hasUnavailableItems,
  initialCartState,
  reconcileCartItems,
} from "../model/cartReducer.js";
import { getCartPricing } from "../model/cartPricing.js";
import {
  cartStorageSignature,
  getCartKey,
  readCart,
  readCartStorageEvent,
  writeCart,
} from "../model/cartStorage.js";

const getBlockedReason = ({ status, isSubmitting }) => {
  if (status === "checking" || isSubmitting) return "checking";
  if (status === "unavailable") return "unavailable";
  if (status === "anonymous" || status === "authenticated") return null;
  return "blocked";
};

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

const isAbortError = (error) =>
  error?.name === "AbortError" || error?.code === "abort_error";

export function CartProvider({ children }) {
  const { user, status, isSubmitting } = useAuth();
  const ownerId = user?.id ?? null;
  const cartKey = getCartKey(ownerId);
  const canActivateCart =
    !isSubmitting &&
    ((status === "anonymous" && !user) ||
      (status === "authenticated" && Boolean(ownerId)));

  const [state, dispatch] = useReducer(cartReducer, initialCartState);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isRefreshingAvailability, setIsRefreshingAvailability] = useState(false);
  const stateRef = useRef(state);
  const scopeRef = useRef(null);
  const scopeGenerationRef = useRef(0);
  const reconcileGenerationRef = useRef(0);
  const reconcileControllerRef = useRef(null);
  const persistedSignatureRef = useRef("[]");

  stateRef.current = state;
  const isCartReady =
    canActivateCart &&
    state.phase === "ready" &&
    state.activeCartKey === cartKey &&
    (state.activeOwnerId ?? null) === (ownerId ?? null);

  scopeRef.current = {
    canActivateCart,
    cartKey,
    isCartReady,
    ownerId,
    state,
  };

  const reconcile = useCallback(async (externalSignal) => {
    const scopeAtStart = scopeRef.current;
    if (!scopeAtStart?.canActivateCart || !scopeAtStart.isCartReady) {
      return {
        success: false,
        reason: "cart_not_ready",
        items: stateRef.current.items,
      };
    }
    if (stateRef.current.items.length === 0) {
      dispatch({ type: "reconcile", catalogItems: [] });
      return {
        success: true,
        catalogItems: [],
        items: [],
        canCheckout: false,
      };
    }

    const generation = reconcileGenerationRef.current + 1;
    const scopeGenerationAtStart = scopeGenerationRef.current;
    reconcileGenerationRef.current = generation;
    reconcileControllerRef.current?.abort();

    const { controller, cleanup } = linkAbortSignal(externalSignal);
    reconcileControllerRef.current = controller;
    const cartKeyAtStart = scopeAtStart.cartKey;
    const ownerIdAtStart = scopeAtStart.ownerId;
    const isCurrentOperation = () =>
      generation === reconcileGenerationRef.current &&
      scopeGenerationRef.current === scopeGenerationAtStart &&
      scopeRef.current?.canActivateCart === true &&
      scopeRef.current.cartKey === cartKeyAtStart &&
      (scopeRef.current.ownerId ?? null) === (ownerIdAtStart ?? null) &&
      !controller.signal.aborted;

    dispatch({ type: "reconcile", status: "loading" });

    try {
      const catalogItems = await loadAllCatalogItems(controller.signal);
      if (!isCurrentOperation()) {
        return {
          success: false,
          aborted: true,
          reason: "stale_reconcile",
          items: stateRef.current.items,
        };
      }

      const reconciledItems = reconcileCartItems(
        stateRef.current.items,
        catalogItems
      );
      dispatch({ type: "reconcile", catalogItems });

      return {
        success: true,
        catalogItems,
        items: reconciledItems,
        canCheckout:
          reconciledItems.length > 0 &&
          reconciledItems.every((line) => line.availability?.status === "available"),
      };
    } catch (error) {
      if (isAbortError(error) || !isCurrentOperation()) {
        return {
          success: false,
          aborted: true,
          reason: "aborted",
          error,
          items: stateRef.current.items,
        };
      }

      dispatch({ type: "reconcile", error });
      return {
        success: false,
        reason: "catalog_unavailable",
        error,
        items: stateRef.current.items,
      };
    } finally {
      cleanup();
      if (reconcileControllerRef.current === controller) {
        reconcileControllerRef.current = null;
      }
    }
  }, []);

  const refreshAvailability = useCallback(async () => {
    setIsRefreshingAvailability(true);
    try {
      const result = await reconcile();
      if (result.success) {
        const hasInsufficientStock = result.items.some((line) => line.availability?.reason === "insufficient");
        toast.success(hasInsufficientStock
          ? "Disponibilidad actualizada. Reduce la cantidad que supera el stock."
          : "Disponibilidad del carrito actualizada.");
      }
    } finally {
      setIsRefreshingAvailability(false);
    }
  }, [reconcile]);

  useEffect(() => {
    scopeGenerationRef.current += 1;
    reconcileGenerationRef.current += 1;
    reconcileControllerRef.current?.abort();
    reconcileControllerRef.current = null;

    dispatch({
      type: "block",
      reason: getBlockedReason({ status, isSubmitting }),
    });
    setIsCartOpen(false);

    if (!canActivateCart) return undefined;

    const stored = readCart(ownerId);
    persistedSignatureRef.current = cartStorageSignature(stored.items);
    dispatch({
      type: "hydrate",
      cartKey: stored.key,
      ownerId,
      items: stored.items,
    });

    return undefined;
  }, [canActivateCart, cartKey, isSubmitting, ownerId, status]);

  useEffect(() => {
    if (
      !canActivateCart ||
      !isCartReady ||
      state.activeCartKey !== cartKey
    ) {
      return undefined;
    }

    const signature = cartStorageSignature(state.items);
    if (signature === persistedSignatureRef.current) return undefined;

    persistedSignatureRef.current = signature;
    writeCart(cartKey, state.items);
    return undefined;
  }, [canActivateCart, cartKey, isCartReady, state.activeCartKey, state.items]);

  useEffect(() => {
    if (!canActivateCart || !isCartReady || typeof window === "undefined") {
      return undefined;
    }

    const handleStorage = (event) => {
      const result = readCartStorageEvent(event, cartKey);
      if (!result.handled) return;

      const currentScope = scopeRef.current;
      if (
        !currentScope?.isCartReady ||
        currentScope.cartKey !== cartKey ||
        (currentScope.ownerId ?? null) !== (ownerId ?? null)
      ) {
        return;
      }

      const signature = cartStorageSignature(result.items);
      if (signature === persistedSignatureRef.current) return;
      persistedSignatureRef.current = signature;
      dispatch({
        type: "hydrate",
        cartKey,
        ownerId,
        items: result.items,
      });
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [canActivateCart, cartKey, isCartReady, ownerId]);

  useEffect(() => {
    if (!canActivateCart || !isCartReady || state.reconcileStatus !== "pending") {
      return undefined;
    }
    void reconcile();
    return undefined;
  }, [canActivateCart, isCartReady, reconcile, state.reconcileStatus]);

  useEffect(() => {
    const event = state.lastEvent;
    if (!event?.message || event.reason === "reconciled") return;

    if (event.kind === "success") {
      toast.success(event.message, event.reason === "quantity_updated"
        ? { toastId: "cart-quantity-updated" }
        : undefined);
    } else {
      toast.error(event.message);
    }
  }, [state.lastEvent]);

  const addToCart = useCallback(
    (line, quantity = 1) => dispatch({ type: "add", line, quantity }),
    []
  );

  const upsertCustomBuildToCart = useCallback(
    (line) => {
      const currentScope = scopeRef.current;
      if (
        !currentScope?.isCartReady ||
        currentScope.cartKey !== cartKey ||
        (currentScope.ownerId ?? null) !== (ownerId ?? null)
      ) {
        return false;
      }
      dispatch({ type: "upsert", line });
      return true;
    },
    [cartKey, ownerId]
  );

  const removeFromCart = useCallback((lineOrKey) => {
    if (typeof lineOrKey === "string") {
      dispatch({ type: "remove", lineKey: lineOrKey, itemCode: lineOrKey });
    } else {
      dispatch({ type: "remove", line: lineOrKey });
    }
  }, []);

  const updateQuantity = useCallback((lineOrKey, quantity) => {
    if (typeof lineOrKey === "string") {
      dispatch({
        type: "setQuantity",
        lineKey: lineOrKey,
        itemCode: lineOrKey,
        quantity,
      });
    } else {
      dispatch({ type: "setQuantity", line: lineOrKey, quantity });
    }
  }, []);

  const clearCart = useCallback(
    (scope = {}) => {
      const expectedCartKey = Object.prototype.hasOwnProperty.call(scope, "cartKey")
        ? scope.cartKey
        : cartKey;
      const expectedOwnerId = Object.prototype.hasOwnProperty.call(scope, "ownerId")
        ? scope.ownerId
        : ownerId;
      const currentScope = scopeRef.current;

      if (
        !currentScope?.isCartReady ||
        currentScope.cartKey !== expectedCartKey ||
        (currentScope.ownerId ?? null) !== (expectedOwnerId ?? null)
      ) {
        return;
      }

      dispatch({ type: "clear" });
    },
    [cartKey, ownerId]
  );

  const clearPurchasedLines = useCallback(
    (lines, scope = {}) => {
      const expectedCartKey = Object.prototype.hasOwnProperty.call(scope, "cartKey")
        ? scope.cartKey
        : cartKey;
      const expectedOwnerId = Object.prototype.hasOwnProperty.call(scope, "ownerId")
        ? scope.ownerId
        : ownerId;
      const currentScope = scopeRef.current;

      if (
        !currentScope?.isCartReady ||
        currentScope.cartKey !== expectedCartKey ||
        (currentScope.ownerId ?? null) !== (expectedOwnerId ?? null)
      ) {
        return;
      }

      dispatch({ type: "remove-purchased", lines });
    },
    [cartKey, ownerId]
  );

  const catalogByCode = useMemo(
    () =>
      new Map(
        state.catalogSnapshot
          .filter((item) => item && typeof item.code === "string")
          .map((item) => [item.code, item])
      ),
    [state.catalogSnapshot]
  );

  const getCatalogItem = useCallback(
    (lineOrCode) => {
      const code =
        typeof lineOrCode === "string" ? lineOrCode : lineOrCode?.itemCode;
      return code ? catalogByCode.get(code) ?? null : null;
    },
    [catalogByCode]
  );

  const pricing = useMemo(
    () =>
      getCartPricing(
        state.items,
        catalogByCode,
        isCartReady && state.reconcileStatus === "success"
      ),
    [catalogByCode, isCartReady, state.items, state.reconcileStatus]
  );
  const estimatedSubtotalClp = pricing.estimatedSubtotalClp;

  const itemCount = useMemo(
    () => state.items.reduce((total, line) => total + line.quantity, 0),
    [state.items]
  );

  const hasUnavailableLines = hasExplicitlyUnavailableItems(state.items);
  const hasUnreconciledLines = hasUnavailableItems(state.items);
  const isReconciling =
    state.reconcileStatus === "pending" || state.reconcileStatus === "loading";

  let checkoutBlockedReason = null;
  if (status === "checking" || isSubmitting) checkoutBlockedReason = "checking";
  else if (status === "unavailable") checkoutBlockedReason = "unavailable";
  else if (status === "anonymous" || !ownerId) {
    checkoutBlockedReason = "authentication_required";
  } else if (!isCartReady) checkoutBlockedReason = "checking";
  else if (isReconciling) checkoutBlockedReason = "reconciling";
  else if (state.reconcileStatus === "error") checkoutBlockedReason = "reconcile_error";
  else if (state.items.length === 0) checkoutBlockedReason = "empty";
  else if (hasUnreconciledLines) checkoutBlockedReason = "unavailable_lines";

  const canCheckout =
    checkoutBlockedReason === null &&
    status === "authenticated" &&
    Boolean(ownerId) &&
    state.items.length > 0;

  const cartStatus = !canActivateCart
    ? getBlockedReason({ status, isSubmitting }) ?? "checking"
    : !isCartReady
      ? "checking"
      : isReconciling
        ? "reconciling"
        : state.reconcileStatus === "error"
          ? "error"
          : hasUnreconciledLines
            ? "needs-reconcile"
            : "ready";

  const cartFeedback = useMemo(() => {
    if (!state.lastEvent?.message) return null;
    return {
      id: state.lastEvent.id,
      kind: state.lastEvent.kind,
      message: state.lastEvent.message,
    };
  }, [state.lastEvent]);

  const value = useMemo(
    () => ({
      items: state.items,
      cartItems: state.items,
      addToCart,
      upsertCustomBuildToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      clearPurchasedLines,
      reconcile,
      refreshAvailability,
      getCatalogItem,
      catalogSnapshot: state.catalogSnapshot,
      pricing,
      estimatedSubtotalClp,
      cartTotal: estimatedSubtotalClp,
      itemCount,
      cartKey,
      cartOwnerId: ownerId,
      activeCartKey: state.activeCartKey,
      isCartOpen,
      setIsCartOpen,
      isCartReady,
      isCartBlocked: !isCartReady,
      cartStatus,
      cartFeedback,
      cartStatusDetail: state.reconcileError,
      checkoutBlockedReason,
      canCheckout,
      isReconciling,
      isRefreshingAvailability,
      hasUnavailableLines,
      hasUnreconciledLines,
      reconcileStatus: state.reconcileStatus,
      getLineKey,
    }),
    [
      addToCart,
      upsertCustomBuildToCart,
      cartKey,
      cartStatus,
      cartFeedback,
      checkoutBlockedReason,
      clearCart,
      clearPurchasedLines,
      estimatedSubtotalClp,
      getCatalogItem,
      hasUnavailableLines,
      hasUnreconciledLines,
      isCartOpen,
      isCartReady,
      isReconciling,
      isRefreshingAvailability,
      itemCount,
      ownerId,
      pricing,
      reconcile,
      refreshAvailability,
      setIsCartOpen,
      state.activeCartKey,
      state.catalogSnapshot,
      state.items,
      state.reconcileError,
      state.reconcileStatus,
      removeFromCart,
      updateQuantity,
      canCheckout,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
