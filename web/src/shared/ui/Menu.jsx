import { useCallback, useEffect, useId, useLayoutEffect, useRef } from "react";
import styles from "./Menu.module.css";

const MENU_ITEM_SELECTOR = [
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(",");

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

const isEnabledMenuItem = (element) =>
  element instanceof HTMLElement &&
  element.isConnected &&
  !element.hidden &&
  !element.closest("[inert]") &&
  !element.closest('[aria-hidden="true"]') &&
  !element.hasAttribute("disabled") &&
  !element.disabled &&
  element.getAttribute("aria-disabled") !== "true" &&
  element.getAttribute("aria-hidden") !== "true" &&
  (typeof window === "undefined" ||
    (window.getComputedStyle(element).display !== "none" &&
      window.getComputedStyle(element).visibility !== "hidden"));

const getMenuItems = (menu) =>
  menu
    ? Array.from(menu.querySelectorAll(MENU_ITEM_SELECTOR)).filter(
        isEnabledMenuItem,
      )
    : [];

const isEditableMenuTarget = (element) => {
  if (!(element instanceof Element)) return false;
  const editableTarget = element.closest(
    "input, textarea, select, [contenteditable]",
  );
  if (!editableTarget) return false;
  if (editableTarget.matches("input, textarea, select")) return true;
  return editableTarget.getAttribute("contenteditable") !== "false";
};

const focusMenuItem = (item) => {
  if (!isEnabledMenuItem(item)) return false;
  try {
    item.focus({ preventScroll: true });
  } catch {
    item.focus();
  }
  return true;
};

export default function Menu({
  children,
  className,
  closeOnItemClick = true,
  closeOnTab = true,
  id,
  labelledBy,
  onClose,
  open = false,
  outsideRef,
  restoreFocusOnClose = true,
  triggerRef,
  ariaLabel,
}) {
  const generatedId = useId().replace(/:/gu, "");
  const menuId = id ?? `menu-${generatedId}`;

  if (!labelledBy && !ariaLabel) {
    throw new TypeError("Menu requires an accessible label.");
  }

  const menuRef = useRef(null);
  const previousFocusRef = useRef(null);
  const wasOpenRef = useRef(false);
  const skipRestoreOnCloseRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const triggerRefValue = useRef(triggerRef);
  onCloseRef.current = onClose;
  triggerRefValue.current = triggerRef;

  const isValidTrigger = useCallback((element) => {
    if (!(element instanceof HTMLElement) || !element.isConnected) return false;
    if (typeof document !== "undefined" && element === document.body) return false;
    if (
      element.matches(":disabled") ||
      element.matches('input[type="hidden"]')
    ) {
      return false;
    }
    const isFocusableTrigger =
      element.tabIndex >= 0 ||
      element.matches(
        'a[href], button, input, select, textarea, summary, [contenteditable="true"]',
      );
    if (!isFocusableTrigger) return false;
    return (
      !element.hidden &&
      !element.closest("[inert]") &&
      !element.closest('[aria-hidden="true"]') &&
      !element.hasAttribute("disabled") &&
      !element.disabled &&
      element.getAttribute("aria-disabled") !== "true" &&
      element.getAttribute("aria-hidden") !== "true" &&
      (typeof window === "undefined" ||
        (window.getComputedStyle(element).display !== "none" &&
          window.getComputedStyle(element).visibility !== "hidden"))
    );
  }, []);

  const restoreFocus = useCallback(() => {
    const target = [
      previousFocusRef.current,
      triggerRefValue.current?.current,
    ].find(isValidTrigger);
    previousFocusRef.current = null;
    if (!target) return;
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  }, [isValidTrigger]);

  const closeMenu = useCallback(
    (reason, shouldRestoreFocus = restoreFocusOnClose) => {
      skipRestoreOnCloseRef.current = !shouldRestoreFocus;
      onCloseRef.current?.({ reason });
    },
    [restoreFocusOnClose],
  );

  useLayoutEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        const activeElement = document.activeElement;
        previousFocusRef.current = isValidTrigger(activeElement)
          ? activeElement
          : isValidTrigger(triggerRefValue.current?.current)
            ? triggerRefValue.current.current
            : null;
        wasOpenRef.current = true;
        const items = getMenuItems(menuRef.current);
        items.forEach((item, index) => {
          item.tabIndex = index === 0 ? 0 : -1;
        });
        focusMenuItem(items[0]);
      }
      return undefined;
    }

    if (!wasOpenRef.current) return undefined;
    wasOpenRef.current = false;
    if (restoreFocusOnClose && !skipRestoreOnCloseRef.current) restoreFocus();
    else previousFocusRef.current = null;
    skipRestoreOnCloseRef.current = false;
    return undefined;
  }, [isValidTrigger, open, restoreFocus, restoreFocusOnClose]);

  useEffect(() => {
    if (!open) return undefined;
    const menu = menuRef.current;
    if (!menu) return undefined;

    const handlePointerDown = (event) => {
      const boundary = outsideRef?.current ?? menu;
      if (!boundary.contains(event.target)) closeMenu("outside", false);
    };

    const handleFocusIn = (event) => {
      const boundary = outsideRef?.current ?? menu;
      if (!boundary.contains(event.target)) closeMenu("outside-focus", false);
    };

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu("escape", true);
        return;
      }
      if (event.key === "Tab" && closeOnTab) {
        closeMenu("tab", false);
        return;
      }
      const isRovingNavigationKey = [
        "ArrowDown",
        "ArrowRight",
        "ArrowUp",
        "ArrowLeft",
        "Home",
        "End",
      ].includes(event.key);
      if (isRovingNavigationKey && isEditableMenuTarget(event.target)) return;

      const target = event.target instanceof Element
        ? event.target.closest(MENU_ITEM_SELECTOR)
        : null;
      if (target && !isEnabledMenuItem(target)) return;

      const items = getMenuItems(menu);
      if (items.length === 0) return;
      const activeIndex = Math.max(items.indexOf(target), 0);

      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = items[(activeIndex + 1) % items.length];
        items.forEach((item) => {
          item.tabIndex = item === next ? 0 : -1;
        });
        focusMenuItem(next);
      } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        const previous = items[(activeIndex - 1 + items.length) % items.length];
        items.forEach((item) => {
          item.tabIndex = item === previous ? 0 : -1;
        });
        focusMenuItem(previous);
      } else if (event.key === "Home") {
        event.preventDefault();
        items.forEach((item, index) => {
          item.tabIndex = index === 0 ? 0 : -1;
        });
        focusMenuItem(items[0]);
      } else if (event.key === "End") {
        event.preventDefault();
        items.forEach((item, index) => {
          item.tabIndex = index === items.length - 1 ? 0 : -1;
        });
        focusMenuItem(items[items.length - 1]);
      }
    };

    const handleClick = (event) => {
      const item = event.target instanceof Element
        ? event.target.closest(MENU_ITEM_SELECTOR)
        : null;
      if (!item || !menu.contains(item)) return;
      if (!isEnabledMenuItem(item)) {
        event.preventDefault();
        return;
      }
      if (closeOnItemClick) closeMenu("item-select", false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    menu.addEventListener("keydown", handleKeyDown);
    menu.addEventListener("click", handleClick);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      menu.removeEventListener("keydown", handleKeyDown);
      menu.removeEventListener("click", handleClick);
    };
  }, [closeMenu, closeOnItemClick, closeOnTab, open, outsideRef]);

  useEffect(
    () => () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        if (restoreFocusOnClose && !skipRestoreOnCloseRef.current) {
          restoreFocus();
        }
        previousFocusRef.current = null;
      }
    },
    [restoreFocus, restoreFocusOnClose],
  );

  if (!open) return null;

  return (
    <div
      ref={menuRef}
      id={menuId}
      className={mergeClasses(styles.menu, className)}
      role="menu"
      aria-label={ariaLabel}
      aria-labelledby={labelledBy}
    >
      {children}
    </div>
  );
}
