import DestructiveTextButton from "../../../shared/ui/DestructiveTextButton.jsx";
import { formatPrice } from "../../../utils/common.js";

const getLineName = (line, catalogItem) => {
  const display = line.display ?? {};
  return (
    catalogItem?.name ??
    display.name ??
    display.model ??
    (line.itemType === "custom-build" ? "Guitarra personalizada" : line.itemCode)
  );
};

export default function OrderReview({ items, getCatalogItem, onRemove, disabled = false }) {
  return (
    <section className="checkout-card" aria-labelledby="checkout-items-title">
      <div className="checkout-card__header">
        <div>
          <p className="checkout-eyebrow">Carrito</p>
          <h2 id="checkout-items-title" tabIndex={-1}>Revisa tus productos</h2>
        </div>
      </div>

      {items.length === 0 ? (
        <p role="status">Tu carrito está vacío.</p>
      ) : (
        <ul className="checkout-items">
          {items.map((line) => {
            const catalogItem = getCatalogItem(line);
            const display = line.display ?? {};
            const name = getLineName(line, catalogItem);
            const imageUrl = catalogItem?.imageUrl ?? display.imageUrl;
            const estimatedPrice = catalogItem?.priceClp;

            return (
              <li className="checkout-item" key={line.itemType + ":" + line.itemCode}>
                <div className="checkout-item__media">
                  {imageUrl ? (
                    <img src={imageUrl} alt="" />
                  ) : (
                    <span aria-hidden="true">Sin imagen</span>
                  )}
                </div>
                <div className="checkout-item__content">
                  <h3>{display.brand ? display.brand + " " + name : name}</h3>
                  <p className="checkout-item__code">Código: {line.itemCode}</p>
                  <p>Cantidad: {line.quantity}</p>
                  {Number.isSafeInteger(estimatedPrice) ? (
                    <p>Precio estimado: {formatPrice(estimatedPrice)}</p>
                  ) : (
                    <p>Precio por verificar</p>
                  )}
                </div>
                <DestructiveTextButton
                  className="checkout-item__remove"
                  onClick={() => onRemove(line)}
                  disabled={disabled}
                  aria-label={`Eliminar ${name} del carrito`}
                >
                  Eliminar
                </DestructiveTextButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
