import { CURRENCY_CODE } from "../../../shared/api/responseValidation.js";
import {
  hasProvisionalShipping,
  PROVISIONAL_SHIPPING_DISCLOSURE,
  PROVISIONAL_SHIPPING_LABEL,
} from "../../../shared/commerce/shipping.js";

const STATUS_LABELS = Object.freeze({
  pending_payment: "Pago pendiente",
  paid: "Pagado",
  processing: "En preparación",
  shipped: "Enviado",
  delivered: "Entregado",
  cancelled: "Cancelado",
});

const RECEIPT_STYLES = [
  ".receipt-document { box-sizing: border-box; width: 190mm; padding: 13mm; color: #171512; background: #ffffff; font: 10pt/1.45 Arial, sans-serif; }",
  ".receipt-document *, .receipt-document *::before, .receipt-document *::after { box-sizing: border-box; }",
  ".receipt-document__header { border-bottom: 2px solid #814506; margin-bottom: 14px; padding-bottom: 10px; overflow-wrap: anywhere; }",
  ".receipt-document__eyebrow, .receipt-document__muted, .receipt-document__label { color: #71695f; margin: 0; }",
  ".receipt-document__eyebrow, .receipt-document__label { font-size: 8pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }",
  ".receipt-document h1 { color: #171512; font-size: 21pt; line-height: 1.2; margin: 4px 0; }",
  ".receipt-document h2 { color: #814506; font-size: 12pt; margin: 15px 0 6px; }",
  ".receipt-document p { margin: 3px 0; }",
  ".receipt-document__definitions { display: grid; gap: 7px 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 0; }",
  ".receipt-document__definitions div { min-width: 0; }",
  ".receipt-document__definitions dd { margin: 2px 0 0; overflow-wrap: anywhere; }",
  ".receipt-document__table { border-collapse: collapse; table-layout: fixed; width: 100%; }",
  ".receipt-document__table th, .receipt-document__table td { border-bottom: 1px solid #eae6df; padding: 7px 5px; text-align: left; vertical-align: top; }",
  ".receipt-document__table th { color: #71695f; font-size: 8pt; font-weight: 700; text-transform: uppercase; }",
  ".receipt-document__table th:first-child, .receipt-document__table td:first-child { width: 48%; overflow-wrap: anywhere; }",
  ".receipt-document__table th:not(:first-child), .receipt-document__table td:not(:first-child) { text-align: right; }",
  ".receipt-document__item-name, .receipt-document__item-code { display: block; overflow-wrap: anywhere; }",
  ".receipt-document__item-code, .receipt-document__configuration { color: #71695f; font-size: 8pt; }",
  ".receipt-document__configuration { margin-top: 4px !important; }",
  ".receipt-document__address { overflow-wrap: anywhere; }",
  ".receipt-document__totals { display: grid; gap: 5px; margin: 12px 0 0 auto; max-width: 90mm; }",
  ".receipt-document__total-line { display: flex; justify-content: space-between; gap: 12px; }",
  ".receipt-document__total-line--grand { border-top: 2px solid #814506; color: #814506; font-size: 12pt; font-weight: 700; margin-top: 4px; padding-top: 7px; }",
  ".receipt-document__shipping-notice { margin: 12px 0 0; padding: 8px; border: 1px solid #814506; border-radius: 4px; background: #eee8de; color: #814506; overflow-wrap: anywhere; }",
  ".receipt-document__shipping-notice strong { display: block; }",
  ".receipt-document__shipping-notice p { margin: 4px 0 0; }",
  ".receipt-document__muted { border-top: 1px solid #eae6df; font-size: 8pt; margin-top: 16px !important; padding-top: 8px; }",
].join("\n");

const asText = (value, fallback = "No disponible") => {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
};

const createTextNode = (tagName, value, className) => {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  node.textContent = asText(value, "");
  return node;
};

const appendDefinition = (definitionList, label, value) => {
  const wrapper = document.createElement("div");
  wrapper.append(
    createTextNode("dt", label, "receipt-document__label"),
    createTextNode("dd", value),
  );
  definitionList.append(wrapper);
};

const formatDate = (value) => {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return asText(value);
  return date.toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" });
};

const formatMoney = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`The normalized ${CURRENCY_CODE} amount was invalid.`);
  }
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: CURRENCY_CODE,
    maximumFractionDigits: 0,
  }).format(value);
};

const statusLabel = (status) => STATUS_LABELS[status] ?? asText(status);

const appendConfigurationSummary = (itemCell, configuration) => {
  if (!configuration) return;

  const details = [];
  if (configuration.bodyName) details.push(`Cuerpo: ${asText(configuration.bodyName)}`);
  if (Array.isArray(configuration.components) && configuration.components.length > 0) {
    details.push(
      `Componentes: ${configuration.components.map((component) => asText(component.name)).join(", ")}`,
    );
  }
  if (configuration.customColor) details.push(`Color: ${asText(configuration.customColor)}`);
  if (configuration.customFret) details.push(`Traste: ${asText(configuration.customFret)}`);
  if (configuration.jackPosition) details.push(`Jack: ${asText(configuration.jackPosition)}`);

  if (details.length > 0) {
    itemCell.append(createTextNode("span", details.join(" · "), "receipt-document__configuration"));
  }
};

const appendShippingDisclosure = (container, shipping) => {
  if (!hasProvisionalShipping(shipping)) return;

  const disclosure = document.createElement("aside");
  disclosure.className = "receipt-document__shipping-notice";
  disclosure.setAttribute("aria-label", "Información sobre el envío");
  disclosure.append(
    createTextNode("strong", PROVISIONAL_SHIPPING_LABEL),
    createTextNode("p", PROVISIONAL_SHIPPING_DISCLOSURE),
  );
  container.append(disclosure);
};

const createReceiptDocument = (order) => {
  if (!order || typeof order !== "object") {
    throw new TypeError("A normalized order snapshot is required to create a receipt.");
  }

  const documentRoot = document.createElement("article");
  documentRoot.className = "receipt-document";

  const style = document.createElement("style");
  style.textContent = RECEIPT_STYLES;
  documentRoot.append(style);

  const header = document.createElement("header");
  header.className = "receipt-document__header";
  header.append(
    createTextNode("p", "Guitarras", "receipt-document__eyebrow"),
    createTextNode("h1", "Comprobante de pedido"),
    createTextNode("p", `Pedido #${asText(order.orderId)}`),
  );
  documentRoot.append(header);

  const orderDetails = document.createElement("section");
  orderDetails.append(createTextNode("h2", "Datos del pedido"));
  const definitions = document.createElement("dl");
  definitions.className = "receipt-document__definitions";
  appendDefinition(definitions, "Fecha", formatDate(order.createdAt));
  appendDefinition(definitions, "Estado", statusLabel(order.status));
  orderDetails.append(definitions);
  documentRoot.append(orderDetails);

  const itemsSection = document.createElement("section");
  itemsSection.append(createTextNode("h2", "Productos"));
  const table = document.createElement("table");
  table.className = "receipt-document__table";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  ["Producto", "Cantidad", "Precio unitario", "Total"].forEach((heading) => {
    headRow.append(createTextNode("th", heading));
  });
  head.append(headRow);

  const tableBody = document.createElement("tbody");
  const items = Array.isArray(order.items) ? order.items : [];
  items.forEach((item) => {
    const itemCell = document.createElement("td");
    itemCell.append(
      createTextNode("strong", item.itemName, "receipt-document__item-name"),
      createTextNode("span", item.itemCode, "receipt-document__item-code"),
    );
    appendConfigurationSummary(itemCell, item.configurationSnapshot);

    const row = document.createElement("tr");
    row.append(
      itemCell,
      createTextNode("td", item.quantity),
      createTextNode("td", formatMoney(item.unitPrice)),
      createTextNode("td", formatMoney(item.lineTotal)),
    );
    tableBody.append(row);
  });
  table.append(head, tableBody);
  itemsSection.append(table);
  documentRoot.append(itemsSection);

  const address = order.addressSnapshot ?? {};
  const addressSection = document.createElement("section");
  addressSection.className = "receipt-document__address";
  addressSection.append(createTextNode("h2", "Dirección de envío"));
  [
    address.streetName,
    [address.commune, address.region].filter(Boolean).join(", "),
    address.addressType,
    address.directions,
  ].forEach((line) => {
    if (line) addressSection.append(createTextNode("p", line));
  });
  documentRoot.append(addressSection);

  const totalsSection = document.createElement("section");
  totalsSection.append(createTextNode("h2", "Resumen"));
  const totals = document.createElement("div");
  totals.className = "receipt-document__totals";
  [
    ["Subtotal", order.subtotal],
    ...(order.discount > 0 ? [["Descuento", order.discount]] : []),
    ["Envío", order.shipping],
    ["Impuestos incluidos", order.tax],
    ["Total", order.total],
  ].forEach(([label, value]) => {
    const line = document.createElement("div");
    line.className = label === "Total"
      ? "receipt-document__total-line receipt-document__total-line--grand"
      : "receipt-document__total-line";
    line.append(
      createTextNode("span", label),
      createTextNode("strong", formatMoney(value)),
    );
    totals.append(line);
  });
  totalsSection.append(totals);
  appendShippingDisclosure(totalsSection, order.shipping);
  documentRoot.append(totalsSection);

  documentRoot.append(
    createTextNode(
      "p",
      "Resumen informativo del pedido según los datos guardados en el servidor.",
      "receipt-document__muted",
    ),
  );
  return documentRoot;
};

const sanitizeFilenamePart = (value) => String(value ?? "order")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-zA-Z0-9._-]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 80) || "order";

export const createReceiptFilename = (order) =>
  "comprobante-pedido-" + sanitizeFilenamePart(order?.orderId) + ".pdf";

const loadHtml2Pdf = async () => {
  const module = await import("html2pdf.js");
  const html2pdf = module.default ?? module;
  if (typeof html2pdf !== "function") {
    throw new Error("The approved PDF renderer is unavailable.");
  }
  return html2pdf;
};

const createAbortError = () => {
  const error = new Error("Receipt generation was aborted.");
  error.name = "AbortError";
  return error;
};

const throwIfAborted = (signal) => {
  if (signal?.aborted) throw createAbortError();
};

const waitForBrowserTask = () =>
  new Promise((resolve) => window.setTimeout(resolve, 0));

export async function renderReceipt(order, { signal = null } = {}) {
  const filename = createReceiptFilename(order);
  let source = null;
  let objectUrl = null;
  let downloadLink = null;
  let downloadTriggered = false;

  try {
    throwIfAborted(signal);
    source = createReceiptDocument(order);
    const html2pdf = await loadHtml2Pdf();
    const pdfBlob = await html2pdf()
      .from(source)
      .set({
        filename,
        margin: 10,
        image: { type: "jpeg", quality: 0.95 },
      })
      .outputPdf("blob");

    throwIfAborted(signal);
    if (!(pdfBlob instanceof Blob)) {
      throw new Error("The PDF renderer did not return a Blob.");
    }

    objectUrl = URL.createObjectURL(pdfBlob);
    downloadLink = document.createElement("a");
    downloadLink.href = objectUrl;
    downloadLink.download = filename;
    downloadLink.setAttribute("aria-hidden", "true");
    downloadLink.style.display = "none";
    document.body.append(downloadLink);
    throwIfAborted(signal);
    downloadLink.click();
    downloadTriggered = true;
  } finally {
    try {
      if (downloadTriggered) await waitForBrowserTask();
    } finally {
      downloadLink?.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }
}
