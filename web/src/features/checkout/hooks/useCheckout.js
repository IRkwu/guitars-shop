import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { useCart } from "../../cart/hooks/useCart.js";
import { getAuthEpoch, isCurrentAuthEpoch } from "../../../shared/api/unauthorized.js";
import {
  createIdempotencyKey,
  listCheckoutAddresses,
  placeOrder,
} from "../api/checkoutApi.js";
import {
  buildCheckoutPayload,
  checkoutPayloadFingerprint,
} from "../model/checkoutPayload.js";
import {
  getFieldErrors,
  presentError,
  presentErrorDetails,
} from "../../../shared/errors/errorPresentation.js";

const EMPTY_INLINE_ADDRESS = Object.freeze({
  street_name: "",
  region: "",
  commune: "",
  directions: "",
  address_type: "",
});

const DEFAULT_FIELD_ERRORS = Object.freeze({});

const isAbortError = (error) =>
  error?.code === "abort_error" || error?.name === "AbortError";

const isUnknownOutcome = (error) =>
  error?.code === "network_error" ||
  error?.status === 0 ||
  (error?.code === "invalid_response" &&
    Number.isInteger(error.status) &&
    error.status >= 200 &&
    error.status < 300);

const isConflict = (error) =>
  error?.status === 409 ||
  [
    "insufficient_stock",
    "custom_build_not_orderable",
    "custom_build_invalid_components",
    "custom_build_component_incompatible",
    "catalog_price_unavailable",
  ].includes(error?.code);

const toErrorMessage = (error) => {
  if (isUnknownOutcome(error)) {
    return "La solicitud puede haber sido recibida. Puedes reintentar con la misma clave de seguridad.";
  }
  return presentError(error, "No fue posible completar el pedido.", "checkout");
};

const getDetails = (error) => presentErrorDetails(error, "checkout");

const getCartInputSignature = (items) =>
  JSON.stringify(
    (Array.isArray(items) ? items : []).map((line) => ({
      itemType: line?.itemType,
      itemCode: line?.itemCode,
      quantity: line?.quantity,
      configuration: line?.configuration ?? null,
    }))
  );

const getCheckoutMaterialSignature = ({
  items,
  addressMode,
  selectedAddressId,
  inlineAddress,
}) =>
  JSON.stringify({
    cart: getCartInputSignature(items),
    addressMode,
    selectedAddressId: addressMode === "saved" ? selectedAddressId ?? null : null,
    inlineAddress: addressMode === "inline" ? inlineAddress : null,
  });

export function useCheckout() {
  const { status: authStatus, user, isSubmitting: authIsSubmitting } = useAuth();
  const {
    cartItems,
    cartKey,
    cartOwnerId,
    cartTotal,
    pricing,
    canCheckout: cartCanCheckout,
    clearPurchasedLines,
    getCatalogItem,
    hasUnavailableLines,
    isReconciling,
    reconcile,
    removeFromCart,
  } = useCart();
  const ownerId = user?.id ?? null;
  const authEpoch = getAuthEpoch();
  const [addresses, setAddresses] = useState([]);
  const [addressStatus, setAddressStatus] = useState("loading");
  const [addressError, setAddressError] = useState(null);
  const [addressMode, setAddressMode] = useState("saved");
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [inlineAddress, setInlineAddress] = useState({ ...EMPTY_INLINE_ADDRESS });
  const [checkoutStatus, setCheckoutStatus] = useState("idle");
  const [checkoutError, setCheckoutError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState(DEFAULT_FIELD_ERRORS);
  const [fieldErrorRevision, setFieldErrorRevision] = useState(0);
  const [conflictDetails, setConflictDetails] = useState([]);
  const [order, setOrder] = useState(null);
  const addressLoadGenerationRef = useRef(0);
  const addressControllerRef = useRef(null);
  const operationRef = useRef(null);
  const operationSequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const cartItemsRef = useRef(cartItems);
  const scopeRef = useRef(null);
  const attemptKeyRef = useRef(null);
  const payloadFingerprintRef = useRef(null);
  const attemptRef = useRef(null);
  const materialInputRef = useRef(null);
  const cartInputSignature = getCartInputSignature(cartItems);
  const materialInputSignature = getCheckoutMaterialSignature({
    items: cartItems,
    addressMode,
    selectedAddressId,
    inlineAddress,
  });

  cartItemsRef.current = cartItems;
  materialInputRef.current = materialInputSignature;
  scopeRef.current = {
    authStatus,
    authIsSubmitting,
    cartKey,
    cartOwnerId,
    ownerId,
    authEpoch,
    materialInputSignature,
  };

  const canUseCheckout =
    authStatus === "authenticated" &&
    !authIsSubmitting &&
    Boolean(ownerId) &&
    Boolean(cartOwnerId) &&
    cartOwnerId === ownerId &&
    cartCanCheckout;

  const resetAttempt = useCallback(() => {
    attemptKeyRef.current = null;
    payloadFingerprintRef.current = null;
    attemptRef.current = null;
  }, []);

  const loadAddresses = useCallback(async () => {
    addressControllerRef.current?.abort();
    const controller = new AbortController();
    const generation = addressLoadGenerationRef.current + 1;
    addressLoadGenerationRef.current = generation;
    addressControllerRef.current = controller;
    const authEpochAtStart = authEpoch;

    if (authStatus !== "authenticated" || authIsSubmitting || !ownerId) {
      setAddresses([]);
      setAddressStatus("idle");
      setAddressError(null);
      setAddressMode("inline");
      setSelectedAddressId(null);
      return null;
    }

    setAddressStatus("loading");
    setAddressError(null);
    try {
      const response = await listCheckoutAddresses(controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        addressLoadGenerationRef.current !== generation ||
        scopeRef.current?.ownerId !== ownerId ||
        scopeRef.current?.authEpoch !== authEpochAtStart ||
        !isCurrentAuthEpoch(authEpochAtStart)
      ) {
        return null;
      }

      const nextAddresses = response.items;
      const defaultAddress =
        nextAddresses.find((address) => address.isDefault) ?? nextAddresses[0];
      setAddresses(nextAddresses);
      setSelectedAddressId(defaultAddress?.addressId ?? null);
      setAddressMode(defaultAddress ? "saved" : "inline");
      setAddressStatus("ready");
      return nextAddresses;
    } catch (error) {
      if (
        !mountedRef.current ||
        isAbortError(error) ||
        !isCurrentAuthEpoch(authEpochAtStart)
      ) {
        return null;
      }
      setAddresses([]);
      setSelectedAddressId(null);
      setAddressMode("inline");
      setAddressStatus("error");
      setAddressError(toErrorMessage(error));
      return null;
    } finally {
      if (addressControllerRef.current === controller) addressControllerRef.current = null;
    }
  }, [authEpoch, authIsSubmitting, authStatus, ownerId]);

  useEffect(() => {
    void loadAddresses();
    return () => {
      addressLoadGenerationRef.current += 1;
      addressControllerRef.current?.abort();
      addressControllerRef.current = null;
    };
  }, [loadAddresses]);

  useEffect(() => {
    const scope = scopeRef.current;
    const attempt = attemptRef.current;
    const attemptRemainsValid =
      !attempt ||
      (attempt.authEpochAtStart === authEpoch &&
        attempt.ownerIdAtStart === ownerId &&
        attempt.cartKeyAtStart === cartKey &&
        attempt.cartOwnerAtStart === cartOwnerId &&
        attempt.cartSignatureAtStart === cartInputSignature &&
        attempt.materialSignatureAtStart === materialInputSignature &&
        scope?.authStatus === "authenticated" &&
        !scope.authIsSubmitting &&
        isCurrentAuthEpoch(authEpoch));

    if (!attemptRemainsValid) resetAttempt();

    const operation = operationRef.current;
    if (!operation) return;
    const remainsValid =
      operation.authEpochAtStart === authEpoch &&
      operation.ownerIdAtStart === ownerId &&
      operation.cartKeyAtStart === cartKey &&
      operation.cartOwnerAtStart === cartOwnerId &&
      operation.cartSignatureAtStart === cartInputSignature &&
      operation.materialSignatureAtStart === materialInputSignature &&
      scope?.authStatus === "authenticated" &&
      !scope.authIsSubmitting &&
      isCurrentAuthEpoch(authEpoch);

    if (remainsValid) return;

    operationSequenceRef.current += 1;
    operation.controller.abort();
    operationRef.current = null;
    resetAttempt();
    setCheckoutStatus("idle");
    setCheckoutError(null);
    setConflictDetails([]);
    setFieldErrors(DEFAULT_FIELD_ERRORS);
  }, [
    authEpoch,
    authIsSubmitting,
    authStatus,
    cartInputSignature,
    materialInputSignature,
    cartKey,
    cartOwnerId,
    ownerId,
    resetAttempt,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationSequenceRef.current += 1;
      operationRef.current?.controller.abort();
      operationRef.current = null;
    };
  }, []);

  const cancelAttempt = useCallback(() => {
    operationSequenceRef.current += 1;
    operationRef.current?.controller.abort();
    operationRef.current = null;
    resetAttempt();
    setCheckoutStatus("idle");
    setCheckoutError(null);
    setConflictDetails([]);
    setFieldErrors(DEFAULT_FIELD_ERRORS);
  }, [resetAttempt]);

  const isCurrentOperation = useCallback((operation) => {
    const scope = scopeRef.current;
    return (
      mountedRef.current &&
      operationRef.current === operation &&
      !operation.controller.signal.aborted &&
      scope?.authStatus === "authenticated" &&
      !scope.authIsSubmitting &&
      scope.ownerId === operation.ownerIdAtStart &&
      scope.cartKey === operation.cartKeyAtStart &&
      scope.cartOwnerId === operation.cartOwnerAtStart &&
      operation.authEpochAtStart === getAuthEpoch() &&
      operation.cartSignatureAtStart === getCartInputSignature(cartItemsRef.current) &&
      operation.materialSignatureAtStart === materialInputRef.current &&
      isCurrentAuthEpoch(operation.authEpochAtStart)
    );
  }, []);

  const getRetryAttempt = useCallback(() => {
    const attempt = attemptRef.current;
    const scope = scopeRef.current;
    if (!attempt || checkoutStatus !== "unknown" || !scope) return null;
    if (
      !attempt.idempotencyKey ||
      !isCurrentAuthEpoch(attempt.authEpochAtStart) ||
      scope.authEpoch !== attempt.authEpochAtStart ||
      scope.authStatus !== "authenticated" ||
      scope.authIsSubmitting ||
      scope.ownerId !== attempt.ownerIdAtStart ||
      scope.cartKey !== attempt.cartKeyAtStart ||
      scope.cartOwnerId !== attempt.cartOwnerAtStart ||
      getCartInputSignature(cartItemsRef.current) !== attempt.cartSignatureAtStart ||
      scope.materialInputSignature !== attempt.materialSignatureAtStart
    ) {
      return null;
    }

    let currentPayload;
    try {
      currentPayload = buildCheckoutPayload({
        items: cartItemsRef.current,
        addressId: addressMode === "saved" ? selectedAddressId : null,
        shippingAddress: addressMode === "inline" ? inlineAddress : null,
      });
    } catch {
      return null;
    }

    return checkoutPayloadFingerprint(currentPayload) === attempt.fingerprint
      ? attempt
      : null;
  }, [addressMode, checkoutStatus, inlineAddress, selectedAddressId]);

  const handleModeChange = useCallback(
    (nextMode) => {
      if (nextMode === "saved" && addresses.length === 0) return;
      resetAttempt();
      setCheckoutError(null);
      setFieldErrors(DEFAULT_FIELD_ERRORS);
      setAddressMode(nextMode);
    },
    [addresses.length, resetAttempt]
  );

  const handleSelectedAddressChange = useCallback(
    (value) => {
      resetAttempt();
      setSelectedAddressId(value || null);
      setFieldErrors(DEFAULT_FIELD_ERRORS);
      setCheckoutError(null);
    },
    [resetAttempt]
  );

  const handleInlineAddressChange = useCallback(
    (event) => {
      const { name, value } = event.target;
      resetAttempt();
      setInlineAddress((current) => ({ ...current, [name]: value }));
      setFieldErrors((current) => {
        if (!current[name]) return current;
        const next = { ...current };
        delete next[name];
        return next;
      });
      setCheckoutError(null);
    },
    [resetAttempt]
  );

  const handleRemoveItem = useCallback(
    (line) => {
      resetAttempt();
      removeFromCart(line);
    },
    [removeFromCart, resetAttempt]
  );

  const handleReconcileConflict = useCallback(async () => {
    setCheckoutStatus("checking");
    const result = await reconcile();
    if (result.success) {
      setCheckoutStatus("idle");
      setCheckoutError(null);
      setConflictDetails([]);
    } else if (!result.aborted) {
      setCheckoutStatus("error");
      setCheckoutError(toErrorMessage(result.error));
    }
    return result;
  }, [reconcile]);

  const handleSubmit = useCallback(
    async (event, retryUnknown = false) => {
      event?.preventDefault();
      if (checkoutStatus === "submitting" || operationRef.current) {
        return { success: false, reason: "duplicate_submit" };
      }

      const capturedAttempt = retryUnknown ? getRetryAttempt() : null;
      if (retryUnknown && !capturedAttempt) {
        resetAttempt();
        setCheckoutStatus("blocked");
        setCheckoutError(
          "La sesión, el carrito o la dirección cambiaron. Verifica los datos antes de iniciar un nuevo intento."
        );
        setConflictDetails([]);
        return { success: false, reason: "retry_invalidated" };
      }

      if (!capturedAttempt && !canUseCheckout) {
        const message = hasUnavailableLines
          ? "Hay productos no disponibles. Actualiza el carrito antes de continuar."
          : "La sesión o el carrito no están listos para confirmar la compra.";
        setCheckoutError(message);
        setCheckoutStatus("blocked");
        return { success: false, reason: "checkout_blocked" };
      }

      const scopeAtStart = scopeRef.current;
      const cartSignatureAtStart = getCartInputSignature(cartItemsRef.current);
      const operation = {
        id: operationSequenceRef.current + 1,
        controller: new AbortController(),
        ownerIdAtStart: scopeAtStart.ownerId,
        cartKeyAtStart: scopeAtStart.cartKey,
        cartOwnerAtStart: scopeAtStart.cartOwnerId,
        authEpochAtStart: capturedAttempt?.authEpochAtStart ?? getAuthEpoch(),
        cartSignatureAtStart: capturedAttempt?.cartSignatureAtStart ?? cartSignatureAtStart,
        materialSignatureAtStart:
          capturedAttempt?.materialSignatureAtStart ?? materialInputSignature,
      };
      operationSequenceRef.current = operation.id;
      operationRef.current = operation;
      setCheckoutStatus(capturedAttempt ? "submitting" : "checking");
      setCheckoutError(null);
      setFieldErrors(DEFAULT_FIELD_ERRORS);
      setConflictDetails([]);

      try {
        let linesAtStart;
        let payload;
        let fingerprint;
        let idempotencyKey;

        if (capturedAttempt) {
          linesAtStart = cartItemsRef.current;
          payload = capturedAttempt.payload;
          fingerprint = capturedAttempt.fingerprint;
          idempotencyKey = capturedAttempt.idempotencyKey;
        } else {
          const reconciliation = await reconcile(operation.controller.signal);
          if (!isCurrentOperation(operation)) return { success: false, reason: "stale_operation" };
          if (!reconciliation.success || !reconciliation.canCheckout) {
            setCheckoutStatus("blocked");
            setCheckoutError(
              reconciliation.error
                ? toErrorMessage(reconciliation.error)
                : "Actualiza la disponibilidad del carrito antes de continuar."
            );
            return { success: false, reason: "reconciliation_failed" };
          }
          if (getCartInputSignature(cartItemsRef.current) !== cartSignatureAtStart) {
            resetAttempt();
            setCheckoutStatus("blocked");
            setCheckoutError("El carrito cambió durante la verificación. Revísalo y vuelve a intentar.");
            return { success: false, reason: "cart_changed" };
          }

          linesAtStart = reconciliation.items ?? cartItemsRef.current;
          payload = buildCheckoutPayload({
            items: linesAtStart,
            addressId: addressMode === "saved" ? selectedAddressId : null,
            shippingAddress: addressMode === "inline" ? inlineAddress : null,
          });
          fingerprint = checkoutPayloadFingerprint(payload);
          if (
            !attemptKeyRef.current ||
            (payloadFingerprintRef.current && payloadFingerprintRef.current !== fingerprint)
          ) {
            attemptKeyRef.current = createIdempotencyKey();
          }
          payloadFingerprintRef.current = fingerprint;
          idempotencyKey = attemptKeyRef.current;
          setCheckoutStatus("submitting");
        }

        if (!isCurrentOperation(operation)) return { success: false, reason: "stale_operation" };
        attemptKeyRef.current = idempotencyKey;
        payloadFingerprintRef.current = fingerprint;
        attemptRef.current = {
          payload,
          fingerprint,
          idempotencyKey,
          authEpochAtStart: operation.authEpochAtStart,
          ownerIdAtStart: operation.ownerIdAtStart,
          cartKeyAtStart: operation.cartKeyAtStart,
          cartOwnerAtStart: operation.cartOwnerAtStart,
          cartSignatureAtStart: operation.cartSignatureAtStart,
          materialSignatureAtStart: operation.materialSignatureAtStart,
        };

        const response = await placeOrder(
          payload,
          idempotencyKey,
          operation.controller.signal
        );
        if (!isCurrentOperation(operation)) return { success: false, reason: "stale_operation" };
        if (getCartInputSignature(cartItemsRef.current) === operation.cartSignatureAtStart) {
          clearPurchasedLines(linesAtStart, {
            cartKey: operation.cartKeyAtStart,
            ownerId: operation.cartOwnerAtStart,
          });
        }
        resetAttempt();
        setOrder(response);
        setCheckoutStatus("success");
        return { success: true, order: response };
      } catch (error) {
        if (!isCurrentOperation(operation)) return { success: false, reason: "stale_operation" };
        if (isAbortError(error)) return { success: false, reason: "aborted" };

        const nextFieldErrors = getFieldErrors(error, {
          context: "checkout",
          rootField: "items",
        });
        setFieldErrors(nextFieldErrors);
        if (Object.keys(nextFieldErrors).length > 0) {
          setFieldErrorRevision((revision) => revision + 1);
        }
        setCheckoutError(toErrorMessage(error));
        setConflictDetails(isConflict(error) ? getDetails(error) : []);
        setCheckoutStatus(
          isUnknownOutcome(error) ? "unknown" : isConflict(error) ? "conflict" : "error"
        );
        return { success: false, error };
      } finally {
        if (operationRef.current === operation) operationRef.current = null;
      }
    },
    [
      addressMode,
      canUseCheckout,
      checkoutStatus,
      clearPurchasedLines,
      getRetryAttempt,
      hasUnavailableLines,
      inlineAddress,
      isCurrentOperation,
      materialInputSignature,
      reconcile,
      resetAttempt,
      selectedAddressId,
    ]
  );

  const handleRetry = useCallback(
    (event) => handleSubmit(event, true),
    [handleSubmit]
  );

  return {
    addresses,
    addressStatus,
    addressError,
    addressMode,
    selectedAddressId,
    inlineAddress,
    fieldErrors,
    fieldErrorRevision,
    checkoutStatus,
    checkoutError,
    conflictDetails,
    order,
    cartItems,
    cartTotal,
    pricing,
    getCatalogItem,
    isReconciling,
    isSubmitting: checkoutStatus === "submitting" || checkoutStatus === "checking",
    canCheckout: canUseCheckout,
    handleModeChange,
    handleSelectedAddressChange,
    handleInlineAddressChange,
    handleRemoveItem,
    handleReconcileConflict,
    handleSubmit,
    handleRetry,
    cancelAttempt,
    loadAddresses,
  };
}
