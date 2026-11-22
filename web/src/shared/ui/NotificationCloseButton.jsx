export default function NotificationCloseButton({ closeToast }) {
  return (
    <button type="button" className="taller-toast-close" aria-label="Cerrar notificación"
      onClick={(event) => { event.stopPropagation(); closeToast(true); }}>
      <span aria-hidden="true">×</span>
    </button>
  );
}
