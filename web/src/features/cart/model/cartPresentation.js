const CART_STATUS_LABELS = Object.freeze({
  blocked: "bloqueado",
  checking: "en verificación",
  error: "con errores",
  "needs-reconcile": "requiere actualización",
  ready: "listo",
  reconciling: "actualizando disponibilidad",
  unavailable: "no disponible",
});

export const cartStatusLabel = (status) => CART_STATUS_LABELS[status] ?? "no disponible";
