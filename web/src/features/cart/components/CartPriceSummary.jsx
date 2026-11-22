import { createElement } from "react";
import { formatPrice } from "../../../utils/common.js";

export default function CartPriceSummary({
  pricing,
  rowClassName,
  as: Row = "div",
}) {
  const showKnown =
    pricing.hasPendingPrices &&
    pricing.pricedLineCount > 0 &&
    Number.isSafeInteger(pricing.knownSubtotalClp);

  return (
    <>
      {showKnown ? (
        createElement(
          Row,
          { className: rowClassName },
          <span>Subtotal conocido:</span>,
          " ",
          <span>{formatPrice(pricing.knownSubtotalClp)}</span>
        )
      ) : null}
      {createElement(
        Row,
        { className: rowClassName },
        pricing.hasPendingPrices ? (
          <span>Total pendiente de verificación</span>
        ) : (
          <>
            <span>Subtotal estimado:</span>
            {" "}
            <span>{formatPrice(pricing.estimatedSubtotalClp)}</span>
          </>
        )
      )}
    </>
  );
}
