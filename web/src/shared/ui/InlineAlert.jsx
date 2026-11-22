import styles from "./InlineAlert.module.css";

const VARIANT_CONFIG = Object.freeze({
  validation: { icon: "!", role: "alert", live: "assertive" },
  request: { icon: "!", role: "alert", live: "assertive" },
  destructive: { icon: "×", role: "alert", live: "assertive" },
  success: { icon: "✓", role: "status", live: "polite" },
  warning: { icon: "!", role: "status", live: "polite" },
});

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

export default function InlineAlert({
  children,
  className,
  icon,
  message,
  variant = "request",
  role,
  "aria-live": ariaLive,
  ref,
  ...alertProps
}) {
  const resolvedVariant = VARIANT_CONFIG[variant] ? variant : "request";
  const config = VARIANT_CONFIG[resolvedVariant];
  const content = children ?? message;

  return (
    <div
      {...alertProps}
      ref={ref}
      className={mergeClasses(
        styles.alert,
        styles[`alert${resolvedVariant[0].toUpperCase()}${resolvedVariant.slice(1)}`],
        className,
      )}
      role={role ?? config.role}
      aria-live={ariaLive ?? config.live}
      aria-atomic="true"
    >
      <span className={styles.icon} aria-hidden="true">
        {icon ?? config.icon}
      </span>
      <div className={styles.content}>{content}</div>
    </div>
  );
}
