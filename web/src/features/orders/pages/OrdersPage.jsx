import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { routeBuilders } from "../../../app/routes.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import { formatDate, formatPrice } from "../../../utils/common.js";
import { listOrders } from "../api/ordersApi.js";
import { hasProvisionalShipping } from "../../../shared/commerce/shipping.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import OrderShippingAlert from "../components/OrderShippingAlert.jsx";
import OrderStatusBadge from "../components/OrderStatusBadge.jsx";
import styles from "../OrderViews.module.css";

function OrderCard({ order }) {
  return (
    <article className={styles.orderCard} aria-labelledby={`order-${order.orderId}-title`}>
      <div className={styles.orderIdentity}>
        <h3 id={`order-${order.orderId}-title`}>Pedido #{order.orderId}</h3>
        <OrderStatusBadge status={order.status} />
      </div>
      <p className={styles.date}>{formatDate(order.createdAt) || "Fecha no disponible"}</p>
      <div className={styles.items}>
        <ul aria-label={`Productos del pedido ${order.orderId}`}>
          {order.items.map((item, index) => (
            <li key={`${item.itemType}-${item.itemCode}-${index}`}>
              {item.itemName} × {item.quantity}
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.orderFooter}>
        <strong className={styles.total}>{formatPrice(order.total)}</strong>
        <Link
          className={`account-card__action account-card__action--secondary ${styles.viewOrder}`}
          to={routeBuilders.orderDetail(order.orderId)}
          aria-label={`Ver detalles del pedido ${order.orderId}`}
        >
          Ver detalles
        </Link>
      </div>
    </article>
  );
}

export default function OrdersPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(8);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const requestRef = useRef(null);

  const loadOrders = useCallback(() => {
    requestRef.current?.abort();
    const request = beginRequest();
    requestRef.current = request.controller;
    setStatus("loading");
    setError("");

    void listOrders(request.signal, page, pageSize)
      .then((response) => {
        if (!request.isCurrent()) return;
        const lastPage = Math.max(1, Math.ceil(response.total / response.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setOrders(response.items);
        setTotal(response.total);
        setPageSize(response.pageSize);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar tus pedidos."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });
  }, [beginRequest, endRequest, page, pageSize]);

  useEffect(() => {
    loadOrders();
    return () => requestRef.current?.abort();
  }, [loadOrders]);

  const changePage = (nextPage) => {
    setStatus("loading");
    setPage(nextPage);
  };

  if (status === "loading") {
    return <section className="account-panel" aria-busy="true"><p role="status">Cargando pedidos…</p></section>;
  }

  if (status === "error") {
    return (
      <section className="account-panel" aria-labelledby="orders-error-title">
        <h2 id="orders-error-title">Pedidos no disponibles</h2>
        <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
        <button type="button" className="account-button" onClick={loadOrders}>Reintentar</button>
      </section>
    );
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const provisionalShipping = orders.find((order) =>
    hasProvisionalShipping(order.shipping),
  )?.shipping;

  return (
    <section className={`account-panel account-panel--paginated ${styles.ordersPanel}`} aria-labelledby="orders-title">
      <div className={`account-panel__heading ${styles.ordersHeading}`}>
        <h2 id="orders-title">Tus pedidos</h2>
        <p className={styles.ordersCount}>
          {total} {total === 1 ? "pedido" : "pedidos"}
        </p>
      </div>
      <OrderShippingAlert shipping={provisionalShipping} />
      {orders.length === 0 ? <p className="account-message">Aún no tienes pedidos.</p> : (
        <ul className={styles.orderList}>
          {orders.map((order) => (
            <li className={styles.orderItem} key={order.orderId}>
              <OrderCard order={order} />
            </li>
          ))}
        </ul>
      )}
      {total > 0 ? (
        <PaginationControls
          page={page}
          pageCount={pageCount}
          total={total}
          label="Páginas de pedidos"
          onPrevious={() => changePage(page - 1)}
          onNext={() => changePage(page + 1)}
        />
      ) : null}
    </section>
  );
}
