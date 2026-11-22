import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ToastContainer } from "react-toastify";
import { NotificationDockContext } from "./NotificationDockContext.js";
import NotificationCloseButton from "./NotificationCloseButton.jsx";
import { createNotificationHost } from "./notificationHost.js";
import { TallerToastTransition } from "./toastTransition.js";
import "react-toastify/dist/ReactToastify.css";
import "./ToastProvider.css";

export default function ToastProvider({ children }) {
  const [host] = useState(createNotificationHost);
  useLayoutEffect(() => {
    if (!host) return undefined;
    host.start();
    return () => host.stop();
  }, [host]);
  return (
    <NotificationDockContext.Provider value={host}>
      {children}
      {host ? createPortal(
        <ToastContainer position="top-right" autoClose={3000} hideProgressBar
          newestOnTop={false} closeOnClick pauseOnFocusLoss
          aria-label="Notificaciones. Alt+T para acceder"
          closeButton={NotificationCloseButton} transition={TallerToastTransition} />,
        host.element,
      ) : null}
    </NotificationDockContext.Provider>
  );
}
