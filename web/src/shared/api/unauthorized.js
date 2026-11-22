const unauthorizedHandlers = new Set();
let authEpoch = 0;

export const getAuthEpoch = () => authEpoch;

export const isCurrentAuthEpoch = (capturedEpoch) =>
  Number.isInteger(capturedEpoch) && capturedEpoch === authEpoch;

export const advanceAuthEpoch = () => {
  authEpoch += 1;
  return authEpoch;
};

export const registerUnauthorizedHandler = (handler) => {
  if (typeof handler !== "function") return () => undefined;

  unauthorizedHandlers.add(handler);

  return () => {
    unauthorizedHandlers.delete(handler);
  };
};

export const notifyUnauthorized = (capturedEpoch) => {
  if (!isCurrentAuthEpoch(capturedEpoch)) return false;

  unauthorizedHandlers.forEach((handler) => {
    if (!isCurrentAuthEpoch(capturedEpoch)) return;
    try {
      handler(capturedEpoch);
    // eslint-disable-next-line no-empty
    } catch {
    }
  });

  return true;
};
