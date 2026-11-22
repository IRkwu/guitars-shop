import { useEffect, useRef, useState } from "react";

export default function DownloadReceiptButton({ order }) {
  const buttonRef = useRef(null);
  const mountedRef = useRef(true);
  const requestRef = useRef(null);
  const [status, setStatus] = useState("idle");
  const isGenerating = status === "generating";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.abort();
    };
  }, []);

  const handleDownload = async () => {
    if (isGenerating) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setStatus("generating");

    try {
      const { renderReceipt } = await import("../receipts/renderReceipt.js");
      await renderReceipt(order, { signal: controller.signal });
      if (!mountedRef.current || controller.signal.aborted) return;
      setStatus("success");
    } catch {
      if (!mountedRef.current || controller.signal.aborted) return;
      setStatus("error");
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (mountedRef.current) {
        window.requestAnimationFrame(() => buttonRef.current?.focus());
      }
    }
  };

  const statusMessage = isGenerating
    ? "Preparando el comprobante…"
    : status === "success"
      ? "Comprobante descargado."
      : status === "error"
        ? "No se pudo generar el comprobante. Inténtalo de nuevo."
        : "El comprobante usa el resumen del pedido del servidor.";

  return (
    <div className="account-card__actions">
      <button
        ref={buttonRef}
        className="account-button"
        type="button"
        onClick={() => void handleDownload()}
        disabled={isGenerating}
        aria-busy={isGenerating}
      >
        {isGenerating ? "Preparando comprobante…" : "Descargar comprobante (PDF)"}
      </button>
      <p className="account-card__meta" role="status" aria-live="polite">
        {statusMessage}
      </p>
    </div>
  );
}
