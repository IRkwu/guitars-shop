import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import FormField from "../../../shared/ui/forms/FormField.jsx";
import FormFieldNotice from "../../../shared/ui/forms/FormFieldNotice.jsx";

const FIELD_NOTICE_ID = "checkout-error-summary";

const formatAddress = (address) =>
  [address.streetName, address.commune, address.region].filter(Boolean).join(", ");

const invalidFieldProps = (invalid) => invalid ? {
  "aria-invalid": true,
  "aria-describedby": FIELD_NOTICE_ID,
} : {};

export default function ShippingAddressForm({
  addresses,
  addressStatus,
  addressError,
  mode,
  selectedAddressId,
  inlineAddress,
  fieldIssues,
  fieldErrorRevision,
  onModeChange,
  onSelectedAddressChange,
  onInlineChange,
  onRetry,
  disabled = false,
}) {
  const hasSavedAddresses = addresses.length > 0;
  const invalidTargets = new Set(fieldIssues.map(({ targetId }) => targetId));
  const isInvalid = (name) => invalidTargets.has(`checkout-address-${name}`);

  return (
    <section
      className="checkout-card"
      aria-labelledby="shipping-address-title"
    >
      <div className="checkout-card__header">
        <div>
          <p className="checkout-eyebrow">Entrega</p>
          <h2 id="shipping-address-title" tabIndex={-1}>Dirección de envío</h2>
        </div>
        {addressStatus === "loading" ? <p role="status">Cargando direcciones…</p> : null}
      </div>

      {addressStatus === "error" ? (
        <InlineAlert variant="request" className="checkout-inline-error">
          <p>{addressError}</p>
          <button type="button" onClick={onRetry} disabled={disabled || addressStatus === "loading"}>
            Reintentar
          </button>
        </InlineAlert>
      ) : null}

      <fieldset className="address-choice" disabled={addressStatus === "loading" || disabled}>
        <legend className="sr-only">Fuente de la dirección</legend>
        <label>
          <input
            type="radio"
            name="checkout-address-mode"
            value="saved"
            checked={mode === "saved"}
            onChange={() => onModeChange("saved")}
            disabled={!hasSavedAddresses}
          />
          Usar una dirección guardada
        </label>
        <label>
          <input
            type="radio"
            name="checkout-address-mode"
            value="inline"
            checked={mode === "inline"}
            onChange={() => onModeChange("inline")}
          />
          Usar una dirección nueva
        </label>
      </fieldset>

      <FormFieldNotice id={FIELD_NOTICE_ID} issues={fieldIssues} revision={fieldErrorRevision} />

      {mode === "saved" && hasSavedAddresses ? (
        <FormField
          className="checkout-field"
          id="checkout-address-id"
          label="Dirección guardada"
        >
          <select
            {...invalidFieldProps(isInvalid("id"))}
            required
            value={selectedAddressId ?? ""}
            onChange={(event) => onSelectedAddressChange(event.target.value)}
            disabled={disabled || addressStatus === "loading"}
            autoComplete="off"
          >
            <option value="" disabled>
              Selecciona una dirección
            </option>
            {addresses.map((address) => (
              <option key={address.addressId} value={address.addressId}>
                {formatAddress(address)}{address.isDefault ? " (predeterminada)" : ""}
              </option>
            ))}
          </select>
        </FormField>
      ) : null}

      {mode === "saved" && !hasSavedAddresses ? (
        <p className="checkout-inline-notice" role="status">
          No tienes direcciones guardadas. Completa una dirección nueva para continuar.
        </p>
      ) : null}

      {mode === "inline" ? (
        <div className="address-fields">
          <AddressField
            id="street_name"
            label="Calle y número"
            value={inlineAddress.street_name}
            invalid={isInvalid("street_name")}
            onChange={onInlineChange}
            disabled={disabled}
          />
          <AddressField
            id="commune"
            label="Comuna"
            value={inlineAddress.commune}
            invalid={isInvalid("commune")}
            onChange={onInlineChange}
            disabled={disabled}
          />
          <AddressField
            id="region"
            label="Región"
            value={inlineAddress.region}
            invalid={isInvalid("region")}
            onChange={onInlineChange}
            disabled={disabled}
          />
          <AddressField
            id="address_type"
            label="Tipo de dirección"
            value={inlineAddress.address_type}
            invalid={isInvalid("address_type")}
            onChange={onInlineChange}
            disabled={disabled}
          />
          <FormField
            className="checkout-field checkout-field--wide"
            id="checkout-address-directions"
            label="Indicaciones (opcional)"
          >
            <textarea
              {...invalidFieldProps(isInvalid("directions"))}
              name="directions"
              rows="3"
              maxLength="200"
              value={inlineAddress.directions}
              onChange={onInlineChange}
              disabled={disabled}
              autoComplete="off"
              inputMode="text"
            />
          </FormField>
        </div>
      ) : null}
    </section>
  );
}

function AddressField({ id, label, value, invalid, onChange, disabled = false }) {
  const fieldId = `checkout-address-${id}`;
  const autoComplete = {
    street_name: "street-address",
    commune: "address-level2",
    region: "address-level1",
  }[id] ?? "off";

  return (
    <FormField className="checkout-field" id={fieldId} label={label}>
      <input
        {...invalidFieldProps(invalid)}
        required
        name={id}
        type="text"
        value={value}
        onChange={onChange}
        disabled={disabled}
        autoComplete={autoComplete}
        inputMode="text"
      />
    </FormField>
  );
}
