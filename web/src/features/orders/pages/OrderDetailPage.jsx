import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { routes } from "../../../app/routes.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import { formatDate, formatPrice } from "../../../utils/common.js";
import { getOrder, getOrderShipment } from "../api/ordersApi.js";
import DownloadReceiptButton from "../components/DownloadReceiptButton.jsx";
import OrderShippingAlert from "../components/OrderShippingAlert.jsx";
import OrderStatusBadge from "../components/OrderStatusBadge.jsx";
import ShipmentProgress from "../components/ShipmentProgress.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import styles from "../OrderViews.module.css";

function ShipmentSection({ order, shipment, status, error, onRetry }) {
  const address = order.addressSnapshot;
  const hasShipment = status === "ready" && shipment;

  return (
    <section className={styles.tracking} aria-labelledby="order-tracking-title">
      <div className={styles.trackingHeading}>
        <h3 id="order-tracking-title">Seguimiento del envío</h3>
        {hasShipment ? <OrderStatusBadge status={shipment.status} /> : null}
      </div>
      {status === "loading" ? (
        <p className="account-message" role="status">Cargando detalles del envío…</p>
      ) : null}
      {status === "error" ? (
        <>
          <InlineAlert variant="request" className={styles.shipmentError}>
            {error}
          </InlineAlert>
          <button
            type="button"
            className={`account-button account-card__action--secondary ${styles.retryShipment}`}
            onClick={onRetry}
          >
            Reintentar consulta del envío
          </button>
        </>
      ) : null}
      {hasShipment ? <ShipmentProgress status={shipment.status} /> : null}
      <div className={styles.trackingDetails}>
        <dl>
          <dt>Dirección registrada</dt>
          <dd>
            {address.streetName}<br />
            {address.commune}, {address.region}<br />
            {address.addressType}
            {address.directions ? <><br />{address.directions}</> : null}
          </dd>
        </dl>
        {hasShipment ? (
          <dl>
            <dt>Referencia y fechas</dt>
            <dd className={styles.shipmentDates}>
              <span>Envío #{shipment.shipmentId}</span>
              {shipment.shipmentDate ? <span>Despachado el {formatDate(shipment.shipmentDate)}</span> : null}
              {shipment.deliveryDate ? <span>Entregado el {formatDate(shipment.deliveryDate)}</span> : null}
            </dd>
          </dl>
        ) : null}
      </div>
    </section>
  );
}

export default function OrderDetailPage() {
  const { orderId } = useParams();
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous") + ":" + orderId;
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [order, setOrder] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [status, setStatus] = useState("loading");
  const [shipmentStatus, setShipmentStatus] = useState("idle");
  const [error, setError] = useState("");
  const [shipmentError, setShipmentError] = useState("");
  const [retryToken, setRetryToken] = useState(0);
  const [shipmentRetryToken, setShipmentRetryToken] = useState(0);
  const orderRequestRef = useRef(null);
  const shipmentRequestRef = useRef(null);

  const retryOrder = useCallback(() => setRetryToken((current) => current + 1), []);
  const retryShipment = useCallback(() => setShipmentRetryToken((current) => current + 1), []);

  useEffect(() => {
    orderRequestRef.current?.abort();
    const request = beginRequest();
    orderRequestRef.current = request.controller;
    setStatus("loading");
    setOrder(null);
    setShipment(null);
    setShipmentStatus("idle");
    setError("");
    setShipmentError("");

    void getOrder(orderId, request.signal)
      .then((response) => {
        if (!request.isCurrent()) return;
        setOrder(response);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar este pedido."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (orderRequestRef.current === request.controller) orderRequestRef.current = null;
      });

    return () => request.controller.abort();
  }, [beginRequest, endRequest, orderId, retryToken]);

  useEffect(() => {
    if (!order) return undefined;
    shipmentRequestRef.current?.abort();
    const request = beginRequest();
    shipmentRequestRef.current = request.controller;
    setShipmentStatus("loading");
    setShipment(null);
    setShipmentError("");

    void getOrderShipment(order.orderId, request.signal)
      .then((response) => {
        if (!request.isCurrent()) return;
        setShipment(response);
        setShipmentStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setShipmentError(getFormErrorMessage(requestError, "Los detalles del envío aún no están disponibles."));
        setShipmentStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (shipmentRequestRef.current === request.controller) shipmentRequestRef.current = null;
      });

    return () => request.controller.abort();
  }, [beginRequest, endRequest, order, shipmentRetryToken]);

  if (status === "loading") {
    return <section className="account-panel" aria-busy="true"><p role="status">Cargando pedido…</p></section>;
  }

  if (status === "error") {
    return (
      <section className="account-panel" aria-labelledby="order-detail-error-title">
        <h2 id="order-detail-error-title">Pedido no disponible</h2>
        <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
        <button type="button" className="account-button" onClick={retryOrder}>Reintentar</button>
        <Link className="account-button account-card__action--secondary" to={routes.profile.orders}>Volver a los pedidos</Link>
      </section>
    );
  }

  return (
    <section className={`account-panel ${styles.detailPage}`} aria-labelledby="order-detail-title">
      <header className={styles.detailHeader}>
        <div className={styles.detailActions}>
          <Link
            className={`account-card__action account-card__action--secondary ${styles.backLink}`}
            to={routes.profile.orders}
          >
            ‹ Volver a pedidos
          </Link>
          <div
            className={styles.receipt}
            data-receipt-slot="order-snapshot"
            aria-label="Acciones del comprobante"
          >
            <DownloadReceiptButton order={order} />
          </div>
        </div>
        <div className={styles.detailIdentity}>
          <div className={styles.detailTitle}>
            <h2 id="order-detail-title">Pedido #{order.orderId}</h2>
            <p className={styles.date}>{formatDate(order.createdAt) || "Fecha no disponible"}</p>
          </div>
          <OrderStatusBadge status={order.status} />
        </div>
      </header>

      <ShipmentSection
        order={order}
        shipment={shipment}
        status={shipmentStatus}
        error={shipmentError}
        onRetry={retryShipment}
      />

      <div className={styles.purchaseGrid}>
        <section className={styles.block} aria-labelledby="order-items-title">
          <h3 id="order-items-title">Productos</h3>
          <ul className={styles.productList}>
            {order.items.map((item, index) => (
              <li className={styles.productLine} key={item.itemType + "-" + item.itemCode + "-" + index}>
                <div>
                  <strong>{item.itemName}</strong>
                  <span className={styles.productCode}>{item.itemCode}</span>
                </div>
                <div className={styles.productTotals}>
                  <strong>{formatPrice(item.lineTotal)}</strong>
                  <span>{item.quantity} × {formatPrice(item.unitPrice)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className={`${styles.block} ${styles.purchaseSummary}`} aria-labelledby="order-summary-title">
          <h3 id="order-summary-title">Resumen de compra · {order.currency}</h3>
          <dl>
            <div className={styles.moneyRow}><dt>Subtotal</dt><dd>{formatPrice(order.subtotal)}</dd></div>
            {order.discount > 0 ? <div className={styles.moneyRow}><dt>Descuento</dt><dd>−{formatPrice(order.discount)}</dd></div> : null}
            <div className={styles.moneyRow}><dt>Impuestos incluidos</dt><dd>{formatPrice(order.tax)}</dd></div>
            <div className={styles.moneyRow}><dt>Envío</dt><dd>{formatPrice(order.shipping)}</dd></div>
            <div className={`${styles.moneyRow} ${styles.grandTotal}`}><dt>Total</dt><dd>{formatPrice(order.total)}</dd></div>
          </dl>
          <OrderShippingAlert shipping={order.shipping} />
        </section>
      </div>
    </section>
  );
}
