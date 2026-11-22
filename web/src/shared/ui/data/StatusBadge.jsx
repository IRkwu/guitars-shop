const STATUS_TONES = Object.freeze({
  active: "success",
  available: "success",
  delivered: "success",
  paid: "success",
  shipped: "accent",
  processing: "accent",
  preparing: "accent",
  pending_payment: "warning",
  pending: "warning",
  draft: "warning",
  cancelled: "danger",
  inactive: "neutral",
  archived: "neutral",
});

const TONE_MARKS = Object.freeze({
  success: "✓",
  accent: "•",
  warning: "!",
  danger: "×",
  neutral: "–",
});

const humanizeStatus = (status) =>
  String(status ?? "Estado desconocido")
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());

const getStatusTone = (status) =>
  STATUS_TONES[String(status ?? "").toLowerCase()] ?? "neutral";

export default function StatusBadge({ status, label, tone, className }) {
  const candidateTone = tone ?? getStatusTone(status);
  const resolvedTone = TONE_MARKS[candidateTone] ? candidateTone : "neutral";
  const resolvedLabel =
    typeof label === "string" && label.trim() ? label : humanizeStatus(status);
  const mark = TONE_MARKS[resolvedTone] ?? TONE_MARKS.neutral;

  return (
    <span
      className={[
        "status-badge",
        `status-badge--${resolvedTone}`,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      data-status={String(status ?? "unknown")}
    >
      <span className="status-badge__mark" aria-hidden="true">
        {mark}
      </span>
      <span>{resolvedLabel}</span>
    </span>
  );
}
