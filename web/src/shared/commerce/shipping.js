export const PROVISIONAL_SHIPPING_AMOUNT = 0;

export const PROVISIONAL_SHIPPING_LABEL = "Envío provisional";

export const PROVISIONAL_SHIPPING_DISCLOSURE =
  "El envío indicado es provisional: se confirmará antes de preparar o despachar tu pedido. $0 no significa envío gratis.";

export const hasProvisionalShipping = (shipping) => shipping === 0;
