import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { routeBuilders } from "../../../app/routes.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import { formatDate } from "../../../utils/common.js";
import { listOrders, getOrderShipment } from "../api/ordersApi.js";
import OrderStatusBadge from "../components/OrderStatusBadge.jsx";
import ShipmentProgress from "../components/ShipmentProgress.jsx";
import styles from "../OrderViews.module.css";

const PAGE_SIZE = 8;

function ShipmentCard({ order, shipment, shipmentError, onRetry }) {
  const shipmentDate = shipment?.deliveryDate
    ? `Entregado el ${formatDate(shipment.deliveryDate)}`
    : shipment?.shipmentDate
      ? `Despachado el ${formatDate(shipment.shipmentDate)}`
      : formatDate(order.createdAt)
        ? `Pedido del ${formatDate(order.createdAt)}`
        : "";

  return (
    <article className={styles.orderCard} aria-labelledby={`shipment-${order.orderId}-title`}>
      <div className={styles.orderIdentity}>
        <h3 id={`shipment-${order.orderId}-title`}>
          {shipment ? `Envío #${shipment.shipmentId}` : `Pedido #${order.orderId}`}
        </h3>
        {shipment ? (
          <OrderStatusBadge status={shipment.status} />
        ) : (
          <span className={styles.shipmentUnavailable}>Envío no disponible</span>
        )}
      </div>
      <p className={styles.shipmentDestination}>
        {order.addressSnapshot.commune}
        {shipmentDate ? <span className={styles.date}> · {shipmentDate}</span> : null}
      </p>
      {shipment ? (
        <ShipmentProgress status={shipment.status} compact />
      ) : shipmentError ? (
        <div className={styles.shipmentFailure}>
          <InlineAlert variant="request">
            {shipmentError}
          </InlineAlert>
          <button
            type="button"
            className={`account-card__action account-card__action--secondary ${styles.retryShipment}`}
            onClick={onRetry}
          >
            Reintentar consulta del envío
          </button>
        </div>
      ) : null}
      <div className={styles.shipmentFooter}>
        <span>Pedido #{order.orderId}</span>
        <Link
          className={`account-card__action account-card__action--secondary ${styles.viewOrder}`}
          to={routeBuilders.orderDetail(order.orderId)}
          aria-label={`Ver pedido #${order.orderId}`}
        >
          Ver pedido
        </Link>
      </div>
    </article>
  );
}

export default function ShipmentsPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [shipments, setShipments] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pageCount: 1 });
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [retryToken, setRetryToken] = useState(0);
  const requestRef = useRef(null);

  const loadShipments = useCallback(() => {
    requestRef.current?.abort();
    const request = beginRequest();
    requestRef.current = request.controller;
    setStatus("loading");
    setError("");

    void listOrders(request.signal, page, PAGE_SIZE)
      .then(async (response) => {
        if (!request.isCurrent()) return;
        const pageCount = Math.max(1, Math.ceil(response.total / response.pageSize));
        if (page > pageCount) {
          setPage(pageCount);
          return;
        }
        const results = await Promise.all(
          response.items.map(async (order) => {
            try {
              return {
                order,
                shipment: await getOrderShipment(order.orderId, request.signal),
                shipmentError: "",
              };
            } catch (requestError) {
              if (requestError?.code === "abort_error") throw requestError;
              return {
                order,
                shipment: null,
                shipmentError: getFormErrorMessage(
                  requestError,
                  "Los detalles del envío aún no están disponibles."
                ),
              };
            }
          })
        );
        if (!request.isCurrent()) return;
        setShipments(results);
        setPagination({ total: response.total, pageCount });
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar los detalles del envío."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });
  }, [beginRequest, endRequest, page]);

  useEffect(() => {
    loadShipments();
    return () => requestRef.current?.abort();
  }, [loadShipments, retryToken]);

  const changePage = (nextPage) => {
    setStatus("loading");
    setPage(nextPage);
  };

  if (status === "loading") {
    return <section className="account-panel" aria-busy="true"><p role="status">Cargando envíos…</p></section>;
  }

  if (status === "error") {
    return (
      <section className="account-panel" aria-labelledby="shipments-error-title">
        <h2 id="shipments-error-title">Envíos no disponibles</h2>
        <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
        <button type="button" className="account-button" onClick={() => setRetryToken((current) => current + 1)}>Reintentar</button>
      </section>
    );
  }

  return (
    <section className={`account-panel account-panel--paginated ${styles.ordersPanel}`} aria-labelledby="shipments-title">
      <div className={`account-panel__heading ${styles.ordersHeading}`}>
        <h2 id="shipments-title">Tus envíos</h2>
        <p className={styles.ordersCount}>
          {pagination.total} {pagination.total === 1 ? "envío" : "envíos"}
        </p>
      </div>
      {shipments.length === 0 ? <p className="account-message">Aún no hay registros de envíos.</p> : (
        <ul className={styles.shipmentList}>
          {shipments.map(({ order, shipment, shipmentError }) => (
            <li className={styles.orderItem} key={order.orderId}>
              <ShipmentCard
                order={order}
                shipment={shipment}
                shipmentError={shipmentError}
                onRetry={() => setRetryToken((current) => current + 1)}
              />
            </li>
          ))}
        </ul>
      )}
      {pagination.total > 0 ? (
        <PaginationControls
          page={page}
          pageCount={pagination.pageCount}
          total={pagination.total}
          label="Páginas de envíos"
          onPrevious={() => changePage(page - 1)}
          onNext={() => changePage(page + 1)}
        />
      ) : null}
    </section>
  );
}
