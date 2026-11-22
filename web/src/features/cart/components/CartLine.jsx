import { MAX_QUANTITY } from "../../../shared/api/responseValidation.js";
import DestructiveTextButton from "../../../shared/ui/DestructiveTextButton.jsx";
import brandStyles from "../../../shared/ui/ProductBrand.module.css";
import ProductImage from "../../../shared/ui/ProductImage.jsx";
import { formatAvailableStock, formatPrice } from "../../../utils/common.js";

const availabilityMessage = (availability, stockAvailable) => {
  if (!availability || availability.status === "pending") {
    return "Verificando disponibilidad…";
  }

  const stockMessage = Number.isSafeInteger(stockAvailable) && stockAvailable > 0
    ? formatAvailableStock(stockAvailable)
    : null;

  if (availability.status === "available") {
    if (availability.reason === "custom_build_server_revalidation") {
      return "El servidor verificará la configuración al confirmar el pedido.";
    }
    return stockMessage ?? "Disponible para comprar.";
  }

  const messages = {
    catalog_unavailable: "No se pudo verificar la disponibilidad.",
    custom_build_requires_server_revalidation:
      "La configuración se verificará en el servidor antes de comprar.",
    inactive: "Este producto ya no está disponible.",
    insufficient: stockMessage
      ? `Hay menos unidades disponibles que las solicitadas. ${stockMessage}.`
      : "Hay menos unidades disponibles que las solicitadas.",
    missing: "Este producto ya no está en el catálogo.",
    out_of_stock: "Este producto está agotado.",
    price_unavailable: "El precio todavía no está disponible.",
  };
  return messages[availability.reason] ?? "No disponible para comprar.";
};

const getLineTitleId = (line) =>
  `cart-line-${line.itemType}-${line.itemCode}`.replace(/[^a-zA-Z0-9_-]/g, "-");

export default function CartLine({ line, catalogItem, onRemove, onSetQuantity, compact = false }) {
  const display = line.display ?? {};
  const name =
    catalogItem?.name ??
    display.name ??
    display.model ??
    (line.itemType === "custom-build" ? "Guitarra personalizada" : line.itemCode);
  const brand = catalogItem?.brand ?? display.brand ?? "";
  const imageUrl = catalogItem?.imageUrl ?? display.imageUrl;
  const priceClp = catalogItem?.priceClp;
  const availability = line.availability;
  const isRegularProduct = line.itemType !== "custom-build";
  const canDecreaseQuantity = isRegularProduct && line.quantity > 1;
  const canIncreaseQuantity = isRegularProduct &&
    availability?.status === "available" && line.quantity < MAX_QUANTITY;
  const stockMessage = availabilityMessage(availability, catalogItem?.stockAvailable);
  const titleId = getLineTitleId(line);
  const decreaseQuantity = () => onSetQuantity(line, line.quantity - 1);
  const increaseQuantity = () => onSetQuantity(line, line.quantity + 1);
  const removeLine = () => onRemove(line);

  if (compact) {
    return (
      <article className="cart-item cart-item--compact" aria-labelledby={titleId}>
        <div className="cart-item-image-container">
          <ProductImage src={imageUrl} alt="" className="cart-item-image"
            fallbackLabel={`Imagen de ${name} no disponible`} />
        </div>
        <section className="cart-item-details" aria-label="Detalles del producto">
          <div className="cart-item-identity">
            <div className="cart-item-heading">
              {brand ? <p className={`cart-item-brand ${brandStyles.label}`}>{brand}</p> : null}
              <h3 id={titleId}>{name}</h3>
            </div>
            <p className="final-price">
              <span className="sr-only">Precio unitario: </span>
              {Number.isSafeInteger(priceClp) ? formatPrice(priceClp) : "Precio pendiente de verificación"}
              {Number.isSafeInteger(priceClp) && line.quantity > 1 ? <span className="cart-unit-label"> c/u</span> : null}
            </p>
          </div>
          <p className="cart-item-availability" role="status">
            {stockMessage}
          </p>
          <div className="cart-item-controls">
            <div className="quantity-controls" role="group" aria-label={`Cantidad de ${name}`}>
              <button type="button" disabled={!canDecreaseQuantity}
                aria-label={`Reducir cantidad de ${name}`}
                onClick={decreaseQuantity}>−</button>
              <span className="quantity" aria-live="polite">{line.quantity}</span>
              <button type="button" disabled={!canIncreaseQuantity}
                aria-label={`Aumentar cantidad de ${name}`}
                onClick={increaseQuantity}>+</button>
            </div>
            <DestructiveTextButton
              className="remove-item"
              onClick={removeLine}
              aria-label={`Eliminar ${name} del carrito`}
            >
              Eliminar
            </DestructiveTextButton>
          </div>
        </section>
      </article>
    );
  }

  return (
    <article className="cart-item" aria-labelledby={titleId}>
      <div className="cart-item-image-container">
        <ProductImage
          src={imageUrl}
          alt=""
          className="cart-item-image"
          fallbackLabel={`Imagen de ${name} no disponible`}
        />
      </div>
      <section className="cart-item-details" aria-label="Detalles del producto">
        <div className="cart-item-heading">
          {brand ? <p className={brandStyles.label}>{brand}</p> : <span className="cart-item-label">Producto</span>}
          <h3 id={titleId}>{name}</h3>
        </div>
        <div className="cart-item-meta">
          <p className="cart-item-code">
            <span className="cart-item-label">Código</span> {line.itemCode}
          </p>
          <div className="cart-item-pricing">
            <span className="cart-item-label">Precio unitario</span>
            {Number.isSafeInteger(priceClp) ? (
              <p className="final-price">{formatPrice(priceClp)}</p>
            ) : (
              <p className="final-price">Precio pendiente de verificación</p>
            )}
          </div>
        </div>
        <p className="cart-item-availability" role="status">
          <span className="cart-item-label">Disponibilidad</span>
          {stockMessage}
        </p>
        <div className="cart-item-controls" aria-label="Cantidad y acciones de cantidad">
          <div className="quantity-controls" role="group" aria-label={`Cantidad de ${name}`}>
            <button
              type="button"
              onClick={decreaseQuantity}
              disabled={!canDecreaseQuantity}
              aria-label={"Reducir cantidad de " + name}
            >
              −
            </button>
            <span className="quantity" aria-live="polite">
              {line.quantity}
            </span>
            <button
              type="button"
              onClick={increaseQuantity}
              disabled={!canIncreaseQuantity}
              aria-label={"Aumentar cantidad de " + name}
            >
              +
            </button>
          </div>
        </div>
      </section>
      <div className="cart-item-actions">
        <DestructiveTextButton
          className="remove-item"
          onClick={removeLine}
          aria-label={"Eliminar " + name + " del carrito"}
        >
          Eliminar
        </DestructiveTextButton>
      </div>
    </article>
  );
}
