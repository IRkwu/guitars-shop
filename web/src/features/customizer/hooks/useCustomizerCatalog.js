import { useCallback, useEffect, useState } from "react";
import { loadCustomizerCatalog } from "../api/customizerApi.js";

const EMPTY_ITEMS = Object.freeze([]);

export const isCustomizerAbortError = (error) =>
  error?.name === "AbortError" ||
  error?.code === "abort_error" ||
  error?.cause?.name === "AbortError";

const initialCatalogState = Object.freeze({
  bodies: EMPTY_ITEMS,
  components: EMPTY_ITEMS,
  error: null,
  stageOrder: EMPTY_ITEMS,
  status: "loading",
});

export function useCustomizerCatalog() {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState(initialCatalogState);

  useEffect(() => {
    const controller = new AbortController();
    let isCurrent = true;

    setState({
      bodies: EMPTY_ITEMS,
      components: EMPTY_ITEMS,
      error: null,
      stageOrder: EMPTY_ITEMS,
      status: "loading",
    });

    loadCustomizerCatalog(controller.signal)
      .then((catalog) => {
        if (!isCurrent) return;
        setState({ ...catalog, error: null, status: "success" });
      })
      .catch((error) => {
        if (!isCurrent || isCustomizerAbortError(error)) return;
        setState({
          bodies: EMPTY_ITEMS,
          components: EMPTY_ITEMS,
          error,
          stageOrder: EMPTY_ITEMS,
          status: "error",
        });
      });

    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [reloadKey]);

  const reload = useCallback(() => setReloadKey((current) => current + 1), []);

  return {
    ...state,
    reload,
  };
}
