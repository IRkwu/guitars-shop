import { useContext, useLayoutEffect, useRef } from "react";
import { NotificationDockContext } from "./NotificationDockContext.js";

export default function NotificationDock({ fallbackFocusRef }) {
  const host = useContext(NotificationDockContext);
  const dockRef = useRef(null);
  useLayoutEffect(() => {
    if (!host || !dockRef.current) return undefined;
    return host.dock(dockRef.current, fallbackFocusRef);
  }, [fallbackFocusRef, host]);
  return <div ref={dockRef} className="cart-notification-dock" />;
}
