import styles from "./DestructiveTextButton.module.css";

export default function DestructiveTextButton({ children, className, ...buttonProps }) {
  return (
    <button
      type="button"
      {...buttonProps}
      className={className ? `${styles.button} ${className}` : styles.button}
    >
      <svg
        className={styles.icon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />
      </svg>
      <span className={styles.label}>{children}</span>
    </button>
  );
}
