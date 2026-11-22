const canFocus = (node) => {
  if (!(node instanceof HTMLElement) || node === document.body || node === document.documentElement || !node.isConnected || node.disabled ||
      node.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  const style = getComputedStyle(node);
  return style.display !== "none" && style.visibility !== "hidden";
};

export function createNotificationHost() {
  if (typeof document === "undefined") return null;
  const element = document.createElement("div");
  element.className = "taller-notification-host";
  let running = false;
  let lease = null;
  let focusedNotice = null;
  let previousControl = null;

  const recoverFocus = () => {
    if (!focusedNotice || focusedNotice.isConnected) return;
    focusedNotice = null;
    if (document.activeElement !== document.body && document.activeElement !== document.documentElement &&
        document.activeElement?.isConnected) return;
    const nextNoticeControl = element.querySelector("button:not([disabled])");
    const target = [nextNoticeControl, lease?.fallbackRef?.current, previousControl].find(canFocus);
    target?.focus({ preventScroll: true });
  };
  const onFocus = (event) => {
    if (event.target === document.body || event.target === document.documentElement) return;
    if (element.contains(event.target)) focusedNotice = event.target;
    else {
      focusedNotice = null;
      if (canFocus(event.target)) previousControl = event.target;
    }
  };
  const observer = new MutationObserver(recoverFocus);

  return {
    element,
    start() {
      running = true;
      (lease?.node?.isConnected ? lease.node : document.body).append(element);
      observer.observe(element, { childList: true, subtree: true });
      document.addEventListener("focusin", onFocus);
    },
    stop() {
      running = false;
      observer.disconnect();
      document.removeEventListener("focusin", onFocus);
      element.remove();
      focusedNotice = null;
      previousControl = null;
    },
    dock(node, fallbackRef) {
      const owner = { node, fallbackRef };
      lease = owner;
      element.dataset.docked = "true";
      node.append(element);
      return () => {
        if (lease !== owner) return;
        lease = null;
        delete element.dataset.docked;
        focusedNotice = null;
        if (running) document.body.append(element);
        else element.remove();
      };
    },
  };
}
