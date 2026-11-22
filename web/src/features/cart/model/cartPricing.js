export function getCartPricing(items, catalogByCode, isCatalogCurrent) {
  let knownSubtotalClp = 0;
  let pricedLineCount = 0;
  let hasPendingPrices = false;
  let hasUnsafeSum = false;

  for (const line of items) {
    const price = catalogByCode.get(line.itemCode)?.priceClp;
    const quantity = line.quantity;
    const isKnown =
      isCatalogCurrent &&
      line.itemType !== "custom-build" &&
      line.availability?.status === "available" &&
      Number.isSafeInteger(price) && price >= 0 &&
      Number.isSafeInteger(quantity) && quantity > 0;
    const amount = isKnown ? price * quantity : null;

    if (!isKnown || !Number.isSafeInteger(amount)) {
      hasPendingPrices = true;
      continue;
    }

    pricedLineCount += 1;
    const nextSubtotal = knownSubtotalClp + amount;
    if (!Number.isSafeInteger(nextSubtotal)) {
      hasUnsafeSum = true;
      hasPendingPrices = true;
    } else if (!hasUnsafeSum) {
      knownSubtotalClp = nextSubtotal;
    }
  }

  return {
    knownSubtotalClp: hasUnsafeSum ? null : knownSubtotalClp,
    pricedLineCount,
    hasPendingPrices,
    estimatedSubtotalClp: hasPendingPrices ? null : knownSubtotalClp,
  };
}
