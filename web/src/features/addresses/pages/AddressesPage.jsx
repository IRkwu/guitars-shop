import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/hooks/useAuth.js";
import {
  archiveAddress,
  createAddress,
  listAllAddresses,
  setDefaultAddress,
  updateAddress,
} from "../api/addressApi.js";
import {
  getFieldErrors,
  getFormErrorMessage,
  toCamelFieldErrors,
} from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import DestructiveTextButton from "../../../shared/ui/DestructiveTextButton.jsx";
import Dialog from "../../../shared/ui/Dialog.jsx";
import FormFieldNotice from "../../../shared/ui/forms/FormFieldNotice.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import FormField from "../../../shared/ui/forms/FormField.jsx";

const MAX_SAVED_ADDRESSES = 5;
const EMPTY_FORM = {
  streetName: "",
  region: "",
  commune: "",
  directions: "",
  addressType: "Casa",
  isDefault: false,
};

const getAddressTypeLabel = (addressType) => addressType === "Home" ? "Casa" : addressType;

const formFields = [
  { name: "streetName", label: "Calle y número", type: "text", inputMode: "text", autoComplete: "street-address" },
  { name: "region", label: "Región", type: "text", inputMode: "text", autoComplete: "address-level1" },
  { name: "commune", label: "Comuna", type: "text", inputMode: "text", autoComplete: "address-level2" },
  { name: "addressType", label: "Tipo de dirección", type: "text", inputMode: "text", autoComplete: "off" },
  { name: "directions", label: "Indicaciones (opcional)", autoComplete: "off" },
];

const localErrorsFor = (form) => {
  const errors = {};
  for (const field of ["streetName", "region", "commune", "addressType"]) {
    const value = form[field].trim();
    if (!value) {
      errors[field] = "Este campo es obligatorio.";
    } else if (value.length < 2) {
      errors[field] = "Usa al menos 2 caracteres.";
    }
  }
  return errors;
};

const toForm = (address) => address ? {
  streetName: address.streetName,
  region: address.region,
  commune: address.commune,
  directions: address.directions ?? "",
  addressType: getAddressTypeLabel(address.addressType),
} : EMPTY_FORM;

function AddressForm({ address, scopeKey, isSaving, disabled, limitReached, onSavingChange, onSaved, onCancel }) {
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [form, setForm] = useState(() => toForm(address));
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldErrorRevision, setFieldErrorRevision] = useState(0);
  const fieldPrefix = address ? "edit-address-" : "new-address-";
  const noticeId = fieldPrefix + "errors";
  const isDisabled = disabled || isSaving || limitReached;
  const fieldIssues = formFields.flatMap(({ name, label }) => fieldErrors[name]
    ? [{ field: name, targetId: fieldPrefix + name, label, message: fieldErrors[name] }]
    : []);

  const handleChange = (event) => {
    const { name, value, checked, type } = event.target;
    setForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isDisabled) return;
    const localErrors = localErrorsFor(form);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError("");
      setFieldErrorRevision((revision) => revision + 1);
      return;
    }

    const payload = {
      streetName: form.streetName.trim(),
      region: form.region.trim(),
      commune: form.commune.trim(),
      directions: form.directions.trim() || null,
      addressType: form.addressType.trim(),
    };
    const request = beginRequest();
    onSavingChange(true);
    setError("");
    setFieldErrors({});
    try {
      const savedAddress = address
        ? await updateAddress(address.addressId, payload, request.signal)
        : await createAddress({ ...payload, isDefault: form.isDefault }, request.signal);
      if (!request.isCurrent()) return;
      if (address) {
        onSaved(savedAddress);
      } else {
        setForm(EMPTY_FORM);
        await onSaved();
      }
    } catch (requestError) {
      if (!request.isCurrent()) return;
      const nextFieldErrors = toCamelFieldErrors(getFieldErrors(requestError));
      setFieldErrors(nextFieldErrors);
      if (formFields.some(({ name }) => nextFieldErrors[name])) {
        setFieldErrorRevision((revision) => revision + 1);
      } else {
        setError(getFormErrorMessage(requestError, "No pudimos guardar esta dirección."));
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) onSavingChange(false);
    }
  };

  if (limitReached) {
    return (
      <InlineAlert variant="warning" className="account-message">
        Puedes guardar hasta {MAX_SAVED_ADDRESSES} direcciones. Elimina una para agregar otra.
      </InlineAlert>
    );
  }

  return (
    <form
      className={address ? "account-form account-form--field-notice" : "account-form account-form--field-notice account-card"}
      onSubmit={handleSubmit}
      noValidate
    >
      {!address ? <h3>Agregar una dirección</h3> : null}
      <FormFieldNotice id={noticeId} issues={fieldIssues} revision={fieldErrorRevision} />
      <div className="account-form__grid">
        {formFields.map((field) => {
          const isDirections = field.name === "directions";
          const Control = isDirections ? "textarea" : "input";
          const invalid = Boolean(fieldErrors[field.name]);
          return (
            <FormField
              className={isDirections ? "account-field account-field--wide" : "account-field"}
              id={fieldPrefix + field.name}
              key={field.name}
              label={field.label}
            >
              <Control
                name={field.name}
                type={field.type}
                rows={isDirections ? 3 : undefined}
                value={form[field.name]}
                onChange={handleChange}
                autoComplete={field.autoComplete}
                inputMode={field.inputMode}
                disabled={isDisabled}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? noticeId : undefined}
              />
            </FormField>
          );
        })}
      </div>
      {!address ? (
        <label className="account-checkbox">
          <input type="checkbox" name="isDefault" checked={form.isDefault} onChange={handleChange} disabled={isDisabled} />
          Usar como dirección predeterminada
        </label>
      ) : null}
      {error ? <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert> : null}
      <div className="account-form__actions">
        {address ? (
          <button type="button" className="account-button account-card__action--secondary" onClick={onCancel} disabled={isDisabled}>
            Cancelar
          </button>
        ) : null}
        <button type="submit" className="account-button" disabled={isDisabled} aria-busy={isSaving}>
          {isSaving ? "Guardando…" : address ? "Guardar cambios" : "Agregar dirección"}
        </button>
      </div>
    </form>
  );
}

export default function AddressesPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [addresses, setAddresses] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [editingAddress, setEditingAddress] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const loadRequestRef = useRef(null);
  const editTriggerRef = useRef(null);
  const isBusy = isSaving || busyId !== null;

  const loadAddresses = useCallback(async ({ keepContent = false } = {}) => {
    loadRequestRef.current?.abort();
    const request = beginRequest();
    loadRequestRef.current = request.controller;
    if (!keepContent) setStatus("loading");
    setError("");

    try {
      const response = await listAllAddresses(request.signal);
      if (!request.isCurrent()) return;
      setAddresses(response.items);
      setStatus("ready");
    } catch (requestError) {
      if (!request.isCurrent()) return;
      const message = keepContent
        ? "No pudimos actualizar la lista de direcciones."
        : "No pudimos cargar tus direcciones.";
      setError(getFormErrorMessage(requestError, message));
      if (!keepContent) setStatus("error");
    } finally {
      endRequest(request);
      if (loadRequestRef.current === request.controller) loadRequestRef.current = null;
    }
  }, [beginRequest, endRequest]);

  useEffect(() => {
    void loadAddresses();
    return () => loadRequestRef.current?.abort();
  }, [loadAddresses]);

  const openEditor = (address, trigger) => {
    editTriggerRef.current = trigger;
    setEditingAddress(address);
  };

  const closeEditor = () => setEditingAddress(null);

  const handleEditSaved = (savedAddress) => {
    setAddresses((current) => current.map((address) =>
      address.addressId === savedAddress.addressId ? savedAddress : address
    ));
    closeEditor();
  };

  const handleDefault = async (addressId) => {
    if (isBusy) return;
    const request = beginRequest();
    setBusyId(addressId);
    setError("");
    try {
      await setDefaultAddress(addressId, request.signal);
      if (!request.isCurrent()) return;
      await loadAddresses({ keepContent: true });
    } catch (requestError) {
      if (request.isCurrent()) {
        setError(getFormErrorMessage(requestError, "No pudimos cambiar la dirección predeterminada."));
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) setBusyId(null);
    }
  };

  const handleArchive = async (addressId) => {
    if (isBusy) return;
    const request = beginRequest();
    setBusyId(addressId);
    setError("");
    try {
      await archiveAddress(addressId, request.signal);
      if (!request.isCurrent()) return;
      await loadAddresses({ keepContent: true });
    } catch (requestError) {
      if (request.isCurrent()) {
        setError(getFormErrorMessage(requestError, "No pudimos eliminar esta dirección."));
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) setBusyId(null);
    }
  };

  if (status === "loading") {
    return <section className="account-panel" aria-busy="true"><p role="status">Cargando direcciones…</p></section>;
  }

  if (status === "error") {
    return (
      <section className="account-panel" aria-labelledby="address-error-title">
        <h2 id="address-error-title">Direcciones no disponibles</h2>
        <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
        <button type="button" className="account-button" onClick={() => void loadAddresses()}>Reintentar</button>
      </section>
    );
  }

  return (
    <section className="account-panel" aria-labelledby="addresses-title">
      <div className="account-panel__heading">
        <div>
          <p className="account-panel__eyebrow">Envío</p>
          <h2 id="addresses-title">Tus direcciones</h2>
        </div>
        <p className="account-panel__hint">Las direcciones eliminadas se conservan en los pedidos anteriores.</p>
      </div>

      <AddressForm
        scopeKey={scopeKey}
        isSaving={isSaving && !editingAddress}
        disabled={busyId !== null || Boolean(editingAddress)}
        limitReached={addresses.length >= MAX_SAVED_ADDRESSES}
        onSavingChange={setIsSaving}
        onSaved={() => loadAddresses({ keepContent: true })}
      />
      {error ? <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert> : null}

      {addresses.length === 0 ? <p className="account-message">Aún no hay direcciones guardadas.</p> : (
        <ul className="account-card-list">
          {addresses.map((address) => (
            <li className="account-card" key={address.addressId}>
              <div className="account-card__heading">
                <div>
                  <h3>{getAddressTypeLabel(address.addressType)}</h3>
                  <p className="account-card__meta">{address.streetName}, {address.commune}, {address.region}</p>
                  {address.directions ? <p className="account-card__meta account-address-directions">{address.directions}</p> : null}
                </div>
                {address.isDefault ? <span className="account-status account-status--delivered">Predeterminada</span> : null}
              </div>
              <div className="account-card__footer">
                <span className="account-card__meta">Dirección #{address.addressId}</span>
                <div className="account-card__actions">
                  {!address.isDefault ? <button type="button" className="account-card__action account-card__action--secondary" onClick={() => void handleDefault(address.addressId)} disabled={isBusy}>{busyId === address.addressId ? "Actualizando…" : "Marcar como predeterminada"}</button> : null}
                  <button
                    type="button"
                    className="account-card__action account-card__action--secondary"
                    onClick={(event) => openEditor(address, event.currentTarget)}
                    disabled={isBusy}
                    aria-haspopup="dialog"
                    aria-label={`Editar dirección en ${address.streetName}`}
                  >
                    Editar
                  </button>
                  <DestructiveTextButton
                    onClick={() => void handleArchive(address.addressId)}
                    disabled={isBusy}
                    aria-label={`Eliminar dirección en ${address.streetName}`}
                  >
                    Eliminar
                  </DestructiveTextButton>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={Boolean(editingAddress)}
        title="Editar dirección"
        closeLabel="Cerrar edición de dirección"
        className="account-edit-dialog"
        initialFocusSelector="#edit-address-streetName"
        triggerRef={editTriggerRef}
        closeOnBackdrop={false}
        closeOnEscape={!isSaving}
        showClose={!isSaving}
        onClose={closeEditor}
      >
        {editingAddress ? (
          <AddressForm
            address={editingAddress}
            scopeKey={scopeKey}
            isSaving={isSaving}
            onSavingChange={setIsSaving}
            onSaved={handleEditSaved}
            onCancel={closeEditor}
          />
        ) : null}
      </Dialog>
    </section>
  );
}
