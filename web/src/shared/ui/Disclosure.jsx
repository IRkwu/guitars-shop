import { useId, useState } from "react";
import styles from "./Disclosure.module.css";

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

const setRefValue = (ref, value) => {
  if (typeof ref === "function") {
    ref(value);
  } else if (ref && typeof ref === "object") {
    ref.current = value;
  }
};

export default function Disclosure({
  buttonClassName,
  buttonId,
  buttonProps = {},
  children,
  className,
  contentClassName,
  contentId,
  contentProps = {},
  defaultOpen = false,
  id,
  label,
  onClick,
  onKeyDown,
  onOpenChange,
  open,
  panelId,
  triggerRef,
}) {
  const generatedId = useId().replace(/:/gu, "");
  const rootId = id ?? `disclosure-${generatedId}`;
  const resolvedButtonId =
    buttonProps.id ?? buttonId ?? `${rootId}-trigger`;
  const resolvedContentId =
    contentProps.id ?? contentId ?? panelId ?? `${rootId}-content`;
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = isControlled ? Boolean(open) : uncontrolledOpen;
  if (
    label === undefined ||
    label === null ||
    (typeof label === "string" && label.trim().length === 0)
  ) {
    throw new TypeError("Disclosure requires an accessible button label.");
  }

  const handleClick = (event) => {
    buttonProps.onClick?.(event);
    onClick?.(event);
    if (event.defaultPrevented) return;

    const nextOpen = !isOpen;
    if (!isControlled) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen, event);
  };

  const handleKeyDown = (event) => {
    buttonProps.onKeyDown?.(event);
    onKeyDown?.(event);
  };

  return (
    <div id={rootId} className={mergeClasses(styles.root, className)} data-open={isOpen ? "true" : "false"}>
      <button
        {...buttonProps}
        ref={(element) => {
          setRefValue(triggerRef, element);
          setRefValue(buttonProps.ref, element);
        }}
        id={resolvedButtonId}
        type={buttonProps.type ?? "button"}
        className={mergeClasses(styles.trigger, buttonClassName)}
        aria-expanded={isOpen}
        aria-controls={resolvedContentId}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        {label}
      </button>
      <div
        {...contentProps}
        id={resolvedContentId}
        className={mergeClasses(styles.content, contentClassName)}
        role={contentProps.role ?? "region"}
        aria-labelledby={contentProps["aria-labelledby"] ?? resolvedButtonId}
        hidden={!isOpen}
      >
        {children}
      </div>
    </div>
  );
}
