import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { formatDate, formatPrice } from "../../../utils/common.js";
import { getFormErrorMessage } from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import ResponsiveDataList from "../../../shared/ui/data/ResponsiveDataList.jsx";
import StatusBadge from "../../../shared/ui/data/StatusBadge.jsx";
import { listAllAdminOrders } from "../api/adminApi.js";
import { statusLabel } from "../../orders/model/orderPresentation.js";
import styles from "../styles/AdminRecords.module.css";

function OrderCreatedAt({ order }) {
  return order.createdAt ? (
    <time className={styles.metadata} dateTime={order.createdAt}>{formatDate(order.createdAt)}</time>
  ) : (
    <span className={styles.metadata}>Fecha no disponible</span>
  );
}

function OrderStatus({ order }) {
  return <StatusBadge className={styles.status} status={order.status} label={statusLabel(order.status)} />;
}

const productLine = (item) => `${item.itemName} × ${item.quantity}`;

const orderColumns = Object.freeze([
  {
    key: "order",
    label: "Pedido",
    priority: "primary",
    render: (order) => (
      <div className={styles.identity}>
        <strong>#{order.orderId}</strong>
        <OrderCreatedAt order={order} />
      </div>
    ),
  },
  {
    key: "items",
    label: "Productos",
    value: (order) => order.items.map(productLine).join(", "),
  },
  {
    key: "status",
    label: "Estado",
    render: (order) => <OrderStatus order={order} />,
  },
  {
    key: "total",
    label: "Total",
    numeric: true,
    render: (order) => <strong className={styles.total}>{formatPrice(order.total)}</strong>,
  },
]);

function renderOrderCard(order) {
  const productCount = order.items.length;
  return (
    <article className={styles.record}>
      <div className={styles.cardHeading}>
        <h3>Pedido #{order.orderId}</h3>
        <OrderStatus order={order} />
      </div>
      <div className={styles.identity}>
        <span className={styles.metadata}>Total</span>
        <strong className={`${styles.total} ${styles.cardTotal}`}>{formatPrice(order.total)}</strong>
        <OrderCreatedAt order={order} />
      </div>
      <details className={styles.products}>
        <summary>Ver {productCount} {productCount === 1 ? "producto" : "productos"}</summary>
        <ul>
          {order.items.map((item, index) => (
            <li key={`${item.itemType}:${item.itemCode}:${index}`}>{productLine(item)}</li>
          ))}
        </ul>
      </details>
    </article>
  );
}

export default function AdminOrdersPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey =
    authStatus + ":" + (user?.id ?? "anonymous") + ":" + (user?.role ?? "none");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [retryToken, setRetryToken] = useState(0);
  const requestRef = useRef(null);

  const loadOrders = useCallback(() => {
    requestRef.current?.abort();
    const request = beginRequest();
    requestRef.current = request.controller;
    setStatus("loading");
    setError("");

    void listAllAdminOrders(request.signal)
      .then((response) => {
        if (!request.isCurrent()) return;
        setOrders(response.items);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar los pedidos de administración."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });
  }, [beginRequest, endRequest]);

  useEffect(() => {
    loadOrders();
    return () => requestRef.current?.abort();
  }, [loadOrders, retryToken]);

  const listStatus = status === "ready" && orders.length === 0 ? "empty" : status;

  return (
    <section
      className="admin-panel"
      aria-labelledby="admin-orders-title"
      aria-busy={status === "loading" ? "true" : undefined}
    >
      <div className={`admin-panel__heading ${styles.heading}`}>
        <h2 id="admin-orders-title">Pedidos</h2>
        {status === "ready" ? (
          <p className={styles.count}>{orders.length} {orders.length === 1 ? "pedido" : "pedidos"}</p>
        ) : null}
      </div>
      <ResponsiveDataList
        ariaLabel="Pedidos de administración"
        caption="Pedidos gestionados por administración"
        columns={orderColumns}
        status={listStatus}
        rows={orders}
        rowKey="orderId"
        loadingMessage="Cargando pedidos…"
        emptyMessage="No hay pedidos disponibles."
        errorMessage={error || "No pudimos cargar los pedidos de administración."}
        onRetry={() => setRetryToken((current) => current + 1)}
        renderCard={renderOrderCard}
      />
    </section>
  );
}
