import {
  Children,
  cloneElement,
  isValidElement,
  useId,
} from "react";
import InlineAlert from "../InlineAlert.jsx";
import styles from "./FormField.module.css";

const uniqueIds = (values) => {
  const ids = values
    .flatMap((value) => (typeof value === "string" ? value.split(/\s+/u) : []))
    .filter(Boolean);
  return ids.length > 0 ? [...new Set(ids)].join(" ") : undefined;
};

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

export default function FormField({
  children,
  className,
  error,
  helpText,
  helpPosition = "before",
  id,
  label,
  required = false,
  helpId,
  errorId,
  errorNoticeId,
  describedBy,
  "aria-describedby": formDescribedBy,
}) {
  const generatedId = useId().replace(/:/gu, "");
  const child = Children.only(children);

  if (!isValidElement(child)) {
    throw new TypeError("FormField requires one native form control child.");
  }

  const fieldId = id ?? child.props.id ?? `form-field-${generatedId}`;
  const resolvedHelpId = helpText ? helpId ?? `${fieldId}-help` : undefined;
  const resolvedErrorId = error ? errorNoticeId ?? errorId ?? `${fieldId}-error` : undefined;
  const childDescribedBy = child.props["aria-describedby"];
  const composedDescribedBy = uniqueIds([
    childDescribedBy,
    describedBy,
    formDescribedBy,
    resolvedHelpId,
    resolvedErrorId,
  ]);
  const callerInvalidState = child.props["aria-invalid"];
  const preservedInvalidState =
    callerInvalidState === true
      ? "true"
      : ["true", "grammar", "spelling"].includes(callerInvalidState)
        ? callerInvalidState
        : undefined;
  const invalidState = error ? "true" : preservedInvalidState;

  const enhancedChild = cloneElement(child, {
    id: fieldId,
    className: mergeClasses(styles.control, child.props.className),
    "aria-describedby": composedDescribedBy,
    "aria-invalid": invalidState,
    required: required || child.props.required || undefined,
  });
  const help = helpText ? (
    <p className={styles.help} id={resolvedHelpId}>
      {helpText}
    </p>
  ) : null;

  return (
    <div className={mergeClasses(styles.field, className)}>
      <label className={styles.label} htmlFor={fieldId}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </label>
      {helpPosition !== "after" ? help : null}
      {enhancedChild}
      {helpPosition === "after" ? help : null}
      {error && !errorNoticeId ? (
        <InlineAlert className={styles.error} id={resolvedErrorId} variant="validation">
          {error}
        </InlineAlert>
      ) : null}
    </div>
  );
}
