import { useCallback, useEffect, useId, useLayoutEffect, useRef } from "react";
import styles from "./Dialog.module.css";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[contenteditable=\"true\"]",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

const dialogStack = [];
const scrollLockOwners = new Set();
let scrollLockSnapshot = null;
let scrollRestoreAllowed = true;

const isBrowser = () =>
  typeof window !== "undefined" && typeof document !== "undefined";

const isValidFocusTarget = (element) => {
  if (!isBrowser() || !(element instanceof HTMLElement)) return false;
  if (
    element === document.body ||
    !element.isConnected ||
    element.hasAttribute("disabled") ||
    element.disabled ||
    element.closest("[inert]") ||
    element.getAttribute("aria-disabled") === "true" ||
    element.getAttribute("aria-hidden") === "true" ||
    element.hidden
  ) {
    return false;
  }

  const computedStyle = window.getComputedStyle(element);
  return computedStyle.display !== "none" && computedStyle.visibility !== "hidden";
};

const focusElement = (element) => {
  if (!isValidFocusTarget(element)) return false;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
  return true;
};

const getFocusableElements = (container) =>
  container
    ? Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        isValidFocusTarget,
      )
    : [];

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

const removeFromDialogStack = (owner) => {
  const index = dialogStack.indexOf(owner);
  if (index >= 0) dialogStack.splice(index, 1);
};

const isTopDialog = (owner) =>
  dialogStack[dialogStack.length - 1] === owner;

const acquireScrollLock = (owner) => {
  if (!isBrowser() || scrollLockOwners.has(owner)) return;

  if (scrollLockOwners.size === 0) {
    const body = document.body;
    const html = document.documentElement;
    const scrollY = window.scrollY;
    scrollLockSnapshot = {
      scrollY,
      body: {
        overflow: body.style.overflow,
        paddingRight: body.style.paddingRight,
        position: body.style.position,
        top: body.style.top,
        width: body.style.width,
      },
      htmlOverflow: html.style.overflow,
    };

    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    scrollRestoreAllowed = true;
  }

  scrollLockOwners.add(owner);
};

const releaseScrollLock = (owner, restorePosition = true) => {
  if (!isBrowser() || !scrollLockOwners.has(owner)) return;
  scrollLockOwners.delete(owner);
  if (!restorePosition) scrollRestoreAllowed = false;
  if (scrollLockOwners.size > 0 || !scrollLockSnapshot) return;

  const snapshot = scrollLockSnapshot;
  const body = document.body;
  const html = document.documentElement;
  body.style.overflow = snapshot.body.overflow;
  body.style.paddingRight = snapshot.body.paddingRight;
  body.style.position = snapshot.body.position;
  body.style.top = snapshot.body.top;
  body.style.width = snapshot.body.width;
  html.style.overflow = snapshot.htmlOverflow;
  scrollLockSnapshot = null;

  if (scrollRestoreAllowed) {
    try {
      window.scrollTo(0, snapshot.scrollY);
    // eslint-disable-next-line no-empty
    } catch {
    }
  }
  scrollRestoreAllowed = true;
};

export default function Dialog({
  children,
  className,
  closeButtonContent = "×",
  closeButtonRef,
  closeLabel = "Cerrar diálogo",
  closeOnBackdrop = true,
  closeOnEscape = true,
  description,
  descriptionId,
  fallbackFocusRef,
  id,
  initialFocusRef,
  initialFocusSelector,
  onAfterClose,
  onClose,
  open = false,
  overlayClassName,
  placement = "center",
  renderHeader,
  restoreFocusOnClose = true,
  restoreScrollOnClose = true,
  routeKey,
  showClose = true,
  title,
  titleId,
  triggerId,
  triggerRef,
  "aria-describedby": ariaDescribedBy,
  "aria-label": ariaLabelAttribute,
  "aria-labelledby": ariaLabelledByAttribute,
  ariaLabel,
  ariaLabelledBy,
  role = "dialog",
  ...dialogProps
}) {
  const generatedId = useId().replace(/:/gu, "");
  const resolvedTitleId = titleId ?? `dialog-title-${generatedId}`;
  const resolvedDescriptionId = description
    ? descriptionId ?? `${resolvedTitleId}-description`
    : undefined;
  const hasTitle =
    title !== undefined &&
    title !== null &&
    (typeof title !== "string" || title.trim().length > 0);

  if (
    !hasTitle &&
    !ariaLabelAttribute &&
    !ariaLabel &&
    !ariaLabelledByAttribute &&
    !ariaLabelledBy
  ) {
    throw new TypeError("Dialog requires a non-empty title or accessible label.");
  }

  const ownerRef = useRef(null);
  if (!ownerRef.current) ownerRef.current = {};
  const panelRef = useRef(null);
  const internalCloseButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const openingRouteKeyRef = useRef(routeKey);
  const wasOpenRef = useRef(false);
  const skipFocusRestoreRef = useRef(false);
  const skipScrollRestoreRef = useRef(false);
  const closeReasonRef = useRef(null);
  const callbacksRef = useRef({
    fallbackFocusRef,
    onAfterClose,
    restoreFocusOnClose,
    restoreScrollOnClose,
    triggerRef,
    triggerId,
  });
  callbacksRef.current = {
    fallbackFocusRef,
    onAfterClose,
    restoreFocusOnClose,
    restoreScrollOnClose,
    triggerRef,
    triggerId,
  };

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const requestClose = useCallback((reason) => {
    closeReasonRef.current = reason;
    onCloseRef.current?.({ reason });
  }, []);

  const assignCloseButtonRef = useCallback(
    (element) => {
      internalCloseButtonRef.current = element;
      if (typeof closeButtonRef === "function") {
        closeButtonRef(element);
      } else if (closeButtonRef && typeof closeButtonRef === "object") {
        closeButtonRef.current = element;
      }
    },
    [closeButtonRef],
  );

  const getTriggerElement = useCallback(() => {
    const trigger = callbacksRef.current.triggerRef?.current;
    if (isValidFocusTarget(trigger)) return trigger;
    const triggerId = callbacksRef.current.triggerId;
    return triggerId && isBrowser() ? document.getElementById(triggerId) : null;
  }, []);

  const restoreFocus = useCallback(() => {
    const previousElement = previousFocusRef.current;
    const triggerElement = getTriggerElement();
    const fallbackElement = callbacksRef.current.fallbackFocusRef?.current;
    const target = [previousElement, triggerElement, fallbackElement].find(
      isValidFocusTarget,
    );
    previousFocusRef.current = null;
    focusElement(target);
  }, [getTriggerElement]);

  const focusInitial = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const focusableElements = getFocusableElements(panel);
    const requestedTarget = initialFocusRef?.current;
    const requestedTargetIsContained =
      requestedTarget === panel ||
      (requestedTarget && panel.contains(requestedTarget));
    const requestedTargetIsFocusable =
      requestedTarget === panel || focusableElements.includes(requestedTarget);
    if (
      requestedTargetIsContained &&
      requestedTargetIsFocusable &&
      focusElement(requestedTarget)
    ) {
      return;
    }

    if (initialFocusSelector) {
      try {
        if (focusElement(panel.querySelector(initialFocusSelector))) return;
      // eslint-disable-next-line no-empty
      } catch {
      }
    }

    const firstFocusable = focusableElements[0];
    if (focusElement(firstFocusable)) return;
    if (focusElement(internalCloseButtonRef.current)) return;
    focusElement(panel);
  }, [initialFocusRef, initialFocusSelector]);

  const finishClose = useCallback(
    (reason) => {
      const owner = ownerRef.current;
      const wasTopDialog = isTopDialog(owner);
      removeFromDialogStack(owner);
      releaseScrollLock(
        owner,
        callbacksRef.current.restoreScrollOnClose &&
          !skipScrollRestoreRef.current,
      );

      if (
        wasTopDialog &&
        callbacksRef.current.restoreFocusOnClose &&
        !skipFocusRestoreRef.current
      ) {
        restoreFocus();
      } else {
        previousFocusRef.current = null;
      }

      callbacksRef.current.onAfterClose?.({ reason });
      skipFocusRestoreRef.current = false;
      skipScrollRestoreRef.current = false;
      closeReasonRef.current = null;
    },
    [restoreFocus],
  );

  useLayoutEffect(() => {
    const owner = ownerRef.current;
    if (open) {
      if (!wasOpenRef.current) {
        const activeElement = isBrowser() ? document.activeElement : null;
        const triggerElement = getTriggerElement();
        previousFocusRef.current = isValidFocusTarget(activeElement)
          ? activeElement
          : isValidFocusTarget(triggerElement)
            ? triggerElement
            : null;
        openingRouteKeyRef.current = routeKey;
        wasOpenRef.current = true;
        skipFocusRestoreRef.current = false;
        skipScrollRestoreRef.current = false;
        closeReasonRef.current = null;
        dialogStack.push(owner);
        acquireScrollLock(owner);
        focusInitial();
      } else if (
        routeKey !== undefined &&
        openingRouteKeyRef.current !== routeKey
      ) {
        skipFocusRestoreRef.current = true;
        skipScrollRestoreRef.current = true;
      }
      return undefined;
    }

    if (!wasOpenRef.current) return undefined;
    if (
      routeKey !== undefined &&
      openingRouteKeyRef.current !== routeKey
    ) {
      skipFocusRestoreRef.current = true;
      skipScrollRestoreRef.current = true;
    }
    wasOpenRef.current = false;
    openingRouteKeyRef.current = undefined;
    finishClose(closeReasonRef.current ?? "controlled");
    return undefined;
  }, [finishClose, focusInitial, getTriggerElement, open, routeKey]);

  useEffect(() => {
    if (
      !open ||
      routeKey === undefined ||
      openingRouteKeyRef.current === routeKey
    ) {
      return undefined;
    }

    skipFocusRestoreRef.current = true;
    skipScrollRestoreRef.current = true;
    requestClose("route-change");
    return undefined;
  }, [open, requestClose, routeKey]);

  useEffect(() => {
    if (!open) return undefined;
    const owner = ownerRef.current;
    const handleFocusIn = (event) => {
      if (!isTopDialog(owner) || panelRef.current?.contains(event.target)) return;
      focusInitial();
    };
    const handleKeyDown = (event) => {
      if (!isTopDialog(owner)) return;
      if (event.key === "Escape") {
        if (!closeOnEscape) return;
        event.preventDefault();
        requestClose("escape");
        return;
      }
      if (event.key !== "Tab") return;

      const focusableElements = getFocusableElements(panelRef.current);
      if (focusableElements.length === 0) {
        event.preventDefault();
        focusElement(panelRef.current);
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const activeElement = document.activeElement;
      if (!panelRef.current?.contains(activeElement)) {
        event.preventDefault();
        focusElement(event.shiftKey ? lastElement : firstElement);
      } else if (event.shiftKey && activeElement === firstElement) {
        event.preventDefault();
        focusElement(lastElement);
      } else if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        focusElement(firstElement);
      }
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeOnEscape, focusInitial, open, requestClose]);

  useEffect(
    () => () => {
      if (!wasOpenRef.current) return;
      wasOpenRef.current = false;
      finishClose(closeReasonRef.current ?? "unmount");
    },
    [finishClose],
  );

  if (!open) return null;

  const labelledBy =
    ariaLabelledByAttribute ??
    ariaLabelledBy ??
    (hasTitle ? resolvedTitleId : undefined);
  const describedBy = ariaDescribedBy ?? resolvedDescriptionId;
  const defaultHeader = (
    <header className={styles.header}>
      <h2 id={resolvedTitleId} className={styles.title}>
        {title}
      </h2>
      {showClose ? (
        <button
          ref={assignCloseButtonRef}
          type="button"
          className={styles.close}
          data-dialog-close="true"
          aria-label={closeLabel}
          onClick={() => requestClose("close-button")}
        >
          {closeButtonContent}
        </button>
      ) : null}
    </header>
  );
  const header =
    typeof renderHeader === "function"
      ? renderHeader({
          close: () => requestClose("close-button"),
          closeButtonRef: assignCloseButtonRef,
          descriptionId: resolvedDescriptionId,
          title,
          titleId: resolvedTitleId,
        })
      : defaultHeader;

  return (
    <div
      className={mergeClasses(styles.overlay, overlayClassName)}
      data-dialog-overlay="true"
      data-dialog-placement={placement}
      onPointerDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) {
          event.preventDefault();
          requestClose("backdrop");
        }
      }}
    >
      <div
        {...dialogProps}
        ref={panelRef}
        id={id}
        className={mergeClasses(styles.panel, className)}
        role={role}
        aria-modal="true"
        aria-label={ariaLabelAttribute ?? ariaLabel}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {header}
        {description ? (
          <p id={resolvedDescriptionId} className={styles.description}>
            {description}
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
