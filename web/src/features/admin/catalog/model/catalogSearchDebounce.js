export function createCatalogSearchDebounce(clock) {
  let handle = null;

  const cancel = () => {
    if (handle !== null) clock.clearTimeout(handle);
    handle = null;
  };

  return {
    cancel,
    schedule(callback) {
      cancel();
      handle = clock.setTimeout(() => {
        handle = null;
        callback();
      }, 300);
    },
  };
}
