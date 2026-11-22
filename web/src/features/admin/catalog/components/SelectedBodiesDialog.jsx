import { useLayoutEffect, useRef } from "react";
import Dialog from "../../../../shared/ui/Dialog.jsx";
import GuitarPartIcon from "../../../../shared/ui/GuitarPartIcon.jsx";

const focusWithoutScrolling = (element) => {
  if (!element?.isConnected || element.disabled) return;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
};

export default function SelectedBodiesDialog({
  open,
  onClose,
  triggerRef,
  items,
  blocked,
  onRemove,
}) {
  const contentRef = useRef(null);
  const closeButtonRef = useRef(null);
  const pendingRemovalIndexRef = useRef(null);

  const removeItem = (code) => {
    if (blocked) return;
    const index = items.findIndex((item) => item.code === code);
    if (index < 0) return;
    pendingRemovalIndexRef.current = index;
    onRemove(code);
  };

  useLayoutEffect(() => {
    const removedIndex = pendingRemovalIndexRef.current;
    if (removedIndex === null) return;
    pendingRemovalIndexRef.current = null;

    const removeButtons = Array.from(
      contentRef.current?.querySelectorAll("button[data-selected-body-remove]") ?? []
    ).filter((button) => !button.disabled);
    const nextTarget = removeButtons[removedIndex] ?? closeButtonRef.current;
    focusWithoutScrolling(nextTarget);
  }, [items, open]);

  return (
    <Dialog
      className="catalog-body-selected-dialog"
      closeButtonRef={closeButtonRef}
      closeLabel="Cerrar cuerpos seleccionados"
      onClose={onClose}
      open={open}
      title={`Cuerpos seleccionados (${items.length})`}
      triggerRef={triggerRef}
    >
      <div className="catalog-body-selected-dialog__content" ref={contentRef}>
        {items.length === 0 ? (
          <p>Aún no seleccionas cuerpos. No implica compatibilidad universal.</p>
        ) : (
          <ul className="catalog-body-selected-dialog__items">
            {items.map((item) => (
              <li className="catalog-body-selected-dialog__item" key={item.code}>
                <GuitarPartIcon
                  category="body"
                  className="catalog-body-selected-dialog__icon"
                />
                <div className="catalog-body-selected-dialog__item-copy">
                  <strong>{item.name}</strong>
                  <code>{item.code}</code>
                  <p
                    className="catalog-body-selected-dialog__status"
                    data-verified={item.verified ? "true" : "false"}
                  >
                    {item.status}
                  </p>
                </div>
                <button
                  aria-label={`Quitar cuerpo ${item.name} (${item.code})`}
                  className="catalog-admin-control"
                  data-selected-body-remove="true"
                  disabled={blocked}
                  onClick={() => removeItem(item.code)}
                  type="button"
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
