import { useCallback, useEffect, useRef } from "react";
import { getAuthEpoch, isCurrentAuthEpoch } from "../api/unauthorized.js";

export const useRequestScope = (scopeKey, options = {}) => {
  const authScoped = options?.authScoped !== false;
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const controllersRef = useRef(new Set());

  useEffect(() => {
    const controllers = controllersRef.current;
    mountedRef.current = true;
    generationRef.current += 1;
    controllers.forEach((controller) => controller.abort());
    controllers.clear();

    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, [scopeKey]);

  const beginRequest = useCallback(() => {
    const controller = new AbortController();
    const generation = generationRef.current;
    const epoch = authScoped ? getAuthEpoch() : null;
    controllersRef.current.add(controller);

    return {
      controller,
      signal: controller.signal,
      isCurrent: () =>
        mountedRef.current &&
        !controller.signal.aborted &&
        generation === generationRef.current &&
        (!authScoped || isCurrentAuthEpoch(epoch)),
    };
  }, [authScoped]);

  const endRequest = useCallback(({ controller }) => {
    controllersRef.current.delete(controller);
  }, []);

  return { beginRequest, endRequest };
};
