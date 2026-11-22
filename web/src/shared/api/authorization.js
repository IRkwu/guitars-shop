import { isCurrentAuthEpoch } from "./unauthorized.js";

const authorizationHandlers = new Set();

export const registerAuthorizationHandler = (handler) => {
  if (typeof handler !== "function") return () => undefined;

  authorizationHandlers.add(handler);

  return () => {
    authorizationHandlers.delete(handler);
  };
};

export const notifyAuthorizationDenied = (capturedAuthEpoch) => {
  if (!isCurrentAuthEpoch(capturedAuthEpoch)) return false;

  for (const handler of [...authorizationHandlers]) {
    if (!isCurrentAuthEpoch(capturedAuthEpoch)) break;

    try {
      void Promise.resolve(handler(capturedAuthEpoch)).catch(() => undefined);
    // eslint-disable-next-line no-empty
    } catch {
    }
  }

  return true;
};
