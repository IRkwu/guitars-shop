import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import Footer from "../../../components/Footer.jsx";
import { routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { getAuthEpoch } from "../../../shared/api/unauthorized.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import ProvisionalShippingNotice from "../../../shared/ui/ProvisionalShippingNotice.jsx";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import { formatPrice } from "../../../utils/common.js";
import { getOrder } from "../../orders/api/ordersApi.js";
import "../styles/checkout.css";

const statusCopy = {
  pending_payment: "Pendiente de pago",
  paid: "Pagado",
  processing: "En preparación",
  shipped: "Enviado",
  delivered: "Entregado",
  cancelled: "Cancelado",
};

const getOrderErrorMessage = (error) => {
  return presentError(
    error,
    "No se pudo cargar la confirmación del pedido.",
    "order_confirmation",
  );
};
const formatDate = (value) => {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Fecha no disponible"
    : date.toLocaleString("es-CL");
};

export default function OrderConfirmationPage() {
  const { orderId } = useParams();
  const { status: authStatus, user } = useAuth();
  const ownerId = user?.id ?? null;
  const scopeKey = authStatus + ":" + (ownerId ?? "anonymous") + ":" + orderId;
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [order, setOrder] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const requestRef = useRef(null);

  const loadOrder = useCallback(() => {
    requestRef.current?.abort();

    const authStatusAtStart = authStatus;
    const ownerIdAtStart = ownerId;
    const authEpochAtStart = getAuthEpoch();

    if (authStatusAtStart !== "authenticated" || !ownerIdAtStart) {
      setOrder(null);
      setStatus(authStatusAtStart === "checking" ? "loading" : "error");
      setError(
        authStatusAtStart === "checking"
          ? null
          : "Inicia sesión para consultar la confirmación del pedido."
      );
      return;
    }

    const request = beginRequest();
    requestRef.current = request.controller;
    setOrder(null);
    setStatus("loading");
    setError(null);

    void getOrder(orderId, request.signal)
      .then((response) => {
        if (
          !request.isCurrent() ||
          authStatusAtStart !== authStatus ||
          ownerIdAtStart !== (user?.id ?? null) ||
          authEpochAtStart !== getAuthEpoch()
        ) {
          return;
        }
        setOrder(response);
        setStatus("success");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getOrderErrorMessage(requestError));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) {
          requestRef.current = null;
        }
      });
  }, [authStatus, beginRequest, endRequest, orderId, ownerId, user?.id]);

  useEffect(() => {
    loadOrder();
    return () => requestRef.current?.abort();
  }, [loadOrder]);

  return (
    <div className="checkout-page">
      <AppHeader />
      <main
        id="main-content"
        tabIndex={-1}
        className="checkout-page__main"
        aria-label="Confirmación del pedido"
        aria-busy={status === "loading"}
      >
        {status === "loading" ? (
          <p role="status">Cargando confirmación…</p>
        ) : null}

        {status === "error" ? (
          <InlineAlert variant="request" className="checkout-alert">
            <p>{error}</p>
            <div className="checkout-alert__actions">
              <button type="button" onClick={loadOrder}>
                Reintentar
              </button>
              <Link to={routes.profile.orders}>Ver mis pedidos</Link>
            </div>
          </InlineAlert>
        ) : null}

        {status === "success" && order ? (
          <section className="confirmation-card checkout-card">
            <p className="checkout-eyebrow">Pedido creado</p>
            <h1 id="order-confirmation-title">Gracias por tu compra</h1>
            <p>
              Tu pedido <strong>#{order.orderId}</strong> fue recibido y quedó en
              estado <strong>{statusCopy[order.status] ?? order.status}</strong>.
            </p>
            {order.status === "pending_payment" ? (
              <p className="confirmation-card__notice">
                El pago aún está pendiente. Esta pantalla no confirma un pago exitoso.
              </p>
            ) : (
              <p className="confirmation-card__notice">
                El estado mostrado proviene del servidor. Esta web no procesa pagos.
              </p>
            )}

            <dl className="confirmation-card__meta">
              <div>
                <dt>Referencia</dt>
                <dd>#{order.orderId}</dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd>{formatDate(order.createdAt)}</dd>
              </div>
              <div>
                <dt>Envío actual</dt>
                <dd>{formatPrice(order.shipping)}</dd>
              </div>
              <div>
                <dt>Total del pedido</dt>
                <dd>{formatPrice(order.total)}</dd>
              </div>
            </dl>
            <ProvisionalShippingNotice shipping={order.shipping} />

            <div className="confirmation-card__actions">
              <Link to={routes.profile.orders} className="checkout-primary-link">
                Ver mis pedidos
              </Link>
              <Link to={routes.catalog} className="checkout-secondary-link">
                Seguir explorando
              </Link>
            </div>
          </section>
        ) : null}
      </main>
      <Footer />
    </div>
  );
}
