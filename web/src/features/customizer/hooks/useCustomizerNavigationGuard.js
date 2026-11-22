import { useCallback, useRef } from "react";
import { useBeforeUnload, useBlocker, useLocation } from "react-router-dom";
import { routes } from "../../../app/routes.js";

const locationKey = (location) =>
  `${location.pathname}${location.search}${location.hash}`;

const destinationKey = (destination) => {
  if (typeof destination === "string") {
    try {
      const target = new URL(destination, "http://customizer.local");
      if (target.origin !== "http://customizer.local") return null;
      return `${target.pathname}${target.search}${target.hash}`;
    } catch {
      return null;
    }
  }

  if (!destination || typeof destination.pathname !== "string") return null;
  const search = destination.search
    ? destination.search.startsWith("?")
      ? destination.search
      : `?${destination.search}`
    : "";
  const hash = destination.hash
    ? destination.hash.startsWith("#")
      ? destination.hash
      : `#${destination.hash}`
    : "";
  return `${destination.pathname}${search}${hash}`;
};

export function useCustomizerNavigationGuard(isDirtyRef) {
  const location = useLocation();
  const currentLocationKey = locationKey(location);
  const currentLocationRef = useRef(currentLocationKey);
  const allowanceRef = useRef(null);

  if (currentLocationRef.current !== currentLocationKey) {
    currentLocationRef.current = currentLocationKey;
    allowanceRef.current = null;
  }

  const blocker = useBlocker(
    useCallback(({ currentLocation, nextLocation, historyAction }) => {
      const allowance = allowanceRef.current;
      allowanceRef.current = null;
      if (
        allowance &&
        allowance.source === locationKey(currentLocation) &&
        allowance.destination === locationKey(nextLocation) &&
        allowance.historyAction === historyAction
      ) {
        return false;
      }

      const selectionChanged =
        currentLocation.search !== nextLocation.search ||
        currentLocation.hash !== nextLocation.hash;
      const leavesCustomizer =
        currentLocation.pathname === routes.customizer &&
        (nextLocation.pathname !== routes.customizer || selectionChanged);
      return Boolean(isDirtyRef.current && leavesCustomizer);
    }, [isDirtyRef]),
  );

  const beforeUnload = useCallback((event) => {
    if (!isDirtyRef.current) return;
    event.preventDefault();
    event.returnValue = "";
  }, [isDirtyRef]);

  useBeforeUnload(beforeUnload);

  const allowNextNavigation = useCallback(
    (destination, { replace = false } = {}) => {
      const resolvedDestination = destinationKey(destination);
      if (!resolvedDestination) return;
      const allowance = {
        source: currentLocationKey,
        destination: resolvedDestination,
        historyAction: replace ? "REPLACE" : "PUSH",
      };
      allowanceRef.current = allowance;
      const clearUnconsumedAllowance = () => {
        if (allowanceRef.current === allowance) allowanceRef.current = null;
      };
      if (typeof queueMicrotask === "function") {
        queueMicrotask(clearUnconsumedAllowance);
      } else {
        Promise.resolve().then(clearUnconsumedAllowance);
      }
    },
    [currentLocationKey],
  );

  return { blocker, allowNextNavigation };
}
