import { Fragment, useEffect, useRef } from "react";
import InlineAlert from "../InlineAlert.jsx";
import styles from "./FormFieldNotice.module.css";

const REQUIRED_MESSAGES = new Set([
  "Este campo es obligatorio.",
  "Completa este campo.",
  "Este campo es obligatorio para publicar.",
]);

function FieldLink({ issue }) {
  return (
    <a href={`#${issue.targetId}`} onClick={(event) => {
      const target = document.getElementById(issue.targetId);
      if (!target) return;
      event.preventDefault();
      target.focus();
    }}>
      {issue.label}
    </a>
  );
}

export default function FormFieldNotice({ className, id, issues, revision, requiredPrefix = "Completa" }) {
  const noticeRef = useRef(null);
  const lastFocus = useRef(0);

  useEffect(() => {
    if (!revision || !issues.length || revision === lastFocus.current) return;
    lastFocus.current = revision;
    noticeRef.current?.focus();
  }, [issues.length, revision]);

  if (issues.length === 0) return null;
  const missing = issues.filter(({ message }) => REQUIRED_MESSAGES.has(message));
  const other = issues.filter(({ message }) => !REQUIRED_MESSAGES.has(message));

  return (
    <InlineAlert
      ref={noticeRef}
      id={id}
      className={className ? `${styles.notice} ${className}` : styles.notice}
      variant="warning"
      role="alert"
      aria-live="assertive"
      tabIndex={-1}
    >
      {missing.length > 0 ? (
        <p>
          {requiredPrefix} {missing.map((issue, index) => (
            <Fragment key={issue.field}>
              {index > 0 ? (index === missing.length - 1 ? " y " : ", ") : null}
              <FieldLink issue={issue} />
            </Fragment>
          ))}.
        </p>
      ) : null}
      {other.map((issue) => (
        <p key={issue.field}><FieldLink issue={issue} /> · {issue.message}</p>
      ))}
    </InlineAlert>
  );
}
