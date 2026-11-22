const statusLabels = {
  pending: "Pendiente de preparación",
  pending_payment: "Pendiente de pago",
  paid: "Pagado",
  processing: "En preparación",
  preparing: "En preparación",
  shipped: "Enviado",
  delivered: "Entregado",
  cancelled: "Cancelado",
};

export const statusLabel = (status) => statusLabels[status] ?? status;
