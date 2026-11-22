import { useId } from "react";
import { isSafeFieldKey, presentFieldError } from "../../errors/errorPresentation.js";
import FormFieldNotice from "./FormFieldNotice.jsx";

const toEntries = (errors) => {
  if (Array.isArray(errors)) {
    return errors
      .map((entry) => [
        entry?.field,
        {
          code: entry?.code,
          errorCode: entry?.errorCode,
          status: entry?.status,
          type: entry?.type,
        },
      ])
      .filter(([field]) => isSafeFieldKey(field));
  }

  return Object.entries(errors ?? {}).filter(([field, message]) => {
    if (!isSafeFieldKey(field)) return false;
    return typeof message === "string" ? message.trim().length > 0 : Boolean(message);
  });
};

const toMessage = (field, message) => {
  if (Array.isArray(message)) {
    return message.length > 0 ? presentFieldError(field) : "";
  }
  if (typeof message === "string") return message.trim();
  if (message && typeof message === "object") {
    return presentFieldError(field, {
      code: message.code,
      errorCode: message.errorCode,
      status: message.status,
      type: message.type,
    });
  }
  return "";
};

const toTargetId = (field, fieldIdMap) => {
  if (!fieldIdMap || !Object.prototype.hasOwnProperty.call(fieldIdMap, field)) {
    return null;
  }
  const mappedId = fieldIdMap[field];
  return typeof mappedId === "string" && mappedId.trim() ? mappedId : null;
};

export default function FormErrorSummary({
  errors,
  fieldIdMap = {},
  fieldLabelMap = {},
  focusKey,
  id,
  className,
  requiredPrefix,
}) {
  const generatedId = useId().replace(/:/gu, "");
  const issues = toEntries(errors)
    .map(([field, message]) => ({
      field,
      label: fieldLabelMap[field] ?? field.replaceAll("_", " "),
      message: toMessage(field, message),
      targetId: toTargetId(field, fieldIdMap),
    }))
    .filter((entry) => entry.message && entry.targetId);

  return (
    <FormFieldNotice
      id={id ?? `form-error-summary-${generatedId}`}
      className={className}
      issues={issues}
      revision={focusKey}
      requiredPrefix={requiredPrefix}
    />
  );
}
