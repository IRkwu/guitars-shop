import { apiRequest } from "../../../shared/api/apiClient.js";

let initialSessionEntry = null;

const readSession = (signal) =>
  apiRequest("/api/v1/auth/session", {
    signal,
  });

const scheduleMicrotask = (callback) => {
  if (typeof queueMicrotask === "function") {
    queueMicrotask(callback);
    return;
  }

  Promise.resolve().then(callback);
};

export const acquireInitialSession = () => {
  let entry = initialSessionEntry;

  if (!entry || entry.aborting || entry.controller.signal.aborted) {
    const controller = new AbortController();
    entry = {
      controller,
      promise: null,
      subscribers: 0,
      settled: false,
      aborting: false,
    };
    entry.promise = readSession(controller.signal).finally(() => {
      entry.settled = true;
      if (initialSessionEntry === entry) {
        initialSessionEntry = null;
      }
    });
    initialSessionEntry = entry;
  }

  entry.subscribers += 1;
  let released = false;

  return {
    promise: entry.promise,
    release: () => {
      if (released) return;
      released = true;
      entry.subscribers = Math.max(0, entry.subscribers - 1);

      if (
        entry.subscribers !== 0 ||
        entry.settled ||
        initialSessionEntry !== entry
      ) {
        return;
      }

      scheduleMicrotask(() => {
        if (
          entry.subscribers === 0 &&
          !entry.settled &&
          initialSessionEntry === entry
        ) {
          entry.aborting = true;
          entry.controller.abort();
        }
      });
    },
  };
};

export const authApi = Object.freeze({
  createSession: (credentials, signal) =>
    apiRequest("/api/v1/auth/session", {
      method: "POST",
      body: credentials,
      signal,
      skipUnauthorized: true,
    }),
  readSession,
  acquireInitialSession,
  deleteSession: (signal) =>
    apiRequest("/api/v1/auth/session", {
      method: "DELETE",
      signal,
    }),
});
