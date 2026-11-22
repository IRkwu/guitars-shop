import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { getProfile, updateProfile } from "../api/profileApi.js";
import {
  getFieldErrors,
  getFormErrorMessage,
  toCamelFieldErrors,
} from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import Dialog from "../../../shared/ui/Dialog.jsx";
import FormField from "../../../shared/ui/forms/FormField.jsx";
import FormFieldNotice from "../../../shared/ui/forms/FormFieldNotice.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import {
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PERSON_NAME_MAX_LENGTH,
  formatChileanMobile,
  fromMobileDigits,
  toMobileDigits,
} from "../../../shared/validation/userFieldRules.js";
import { readPasswordErrors, readProfileChanges, readProfileErrors } from "../model/profileFormRules.js";

const FIELD_NOTICE_ID = "profile-error-summary";
const PASSWORD_NOTICE_ID = "password-error-summary";
const PHONE_PREFIX_ID = "profile-phone-prefix";
const EMPTY_FORM = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  birthDate: "",
  currentPassword: "",
};
const EMPTY_PASSWORD_FORM = { currentPassword: "", password: "", passwordConfirmation: "" };

const profileFields = [
  { name: "firstName", label: "Nombre", type: "text", inputMode: "text", autoComplete: "given-name" },
  { name: "lastName", label: "Apellido", type: "text", inputMode: "text", autoComplete: "family-name" },
  { name: "email", label: "Correo electrónico", type: "email", inputMode: "email", autoComplete: "email" },
  { name: "phone", label: "Teléfono", type: "tel", inputMode: "tel", autoComplete: "tel" },
  { name: "birthDate", label: "Fecha de nacimiento", type: "date", autoComplete: "bday" },
];

const formFields = [
  { name: "firstName", label: "Nombre", type: "text", inputMode: "text", autoComplete: "given-name", maxLength: PERSON_NAME_MAX_LENGTH },
  { name: "lastName", label: "Apellido", type: "text", inputMode: "text", autoComplete: "family-name", maxLength: PERSON_NAME_MAX_LENGTH },
  { name: "email", label: "Correo electrónico", type: "email", inputMode: "email", autoComplete: "email", maxLength: EMAIL_MAX_LENGTH },
  { name: "phone", label: "Teléfono", type: "tel", inputMode: "numeric", autoComplete: "tel-national", placeholder: "1234 5678" },
  {
    name: "birthDate",
    label: "Fecha de nacimiento",
    type: "date",
    readOnly: true,
    helpText: "Si necesitas corregirla, contáctanos.",
    helpPosition: "after",
  },
  { name: "currentPassword", label: "Contraseña actual", type: "password", autoComplete: "current-password", maxLength: PASSWORD_MAX_LENGTH },
];

const passwordFields = [
  { name: "currentPassword", label: "Contraseña actual", autoComplete: "current-password" },
  { name: "password", label: "Nueva contraseña", autoComplete: "new-password" },
  { name: "passwordConfirmation", label: "Confirmar nueva contraseña", autoComplete: "new-password" },
];

const readForm = (profile) => ({
  firstName: profile?.firstName ?? "",
  lastName: profile?.lastName ?? "",
  email: profile?.email ?? "",
  phone: profile?.phone ?? "",
  birthDate: profile?.birthDate ?? "",
  currentPassword: "",
});

export default function ProfileOverviewPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [phoneDigits, setPhoneDigits] = useState("");
  const [status, setStatus] = useState("loading");
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldErrorRevision, setFieldErrorRevision] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const loadRequestRef = useRef(null);
  const editTriggerRef = useRef(null);
  const passwordTriggerRef = useRef(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState(EMPTY_PASSWORD_FORM);
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordRevision, setPasswordRevision] = useState(0);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const loadProfile = useCallback(() => {
    loadRequestRef.current?.abort();
    const request = beginRequest();
    loadRequestRef.current = request.controller;
    setStatus("loading");
    setError("");
    setFieldErrors({});

    void getProfile(request.signal)
      .then((data) => {
        if (!request.isCurrent()) return;
        setProfile(data);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar tu perfil."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (loadRequestRef.current === request.controller) loadRequestRef.current = null;
      });
  }, [beginRequest, endRequest]);

  useEffect(() => {
    loadProfile();
    return () => loadRequestRef.current?.abort();
  }, [loadProfile]);

  const openEditor = () => {
    setForm(readForm(profile));
    setPhoneDigits(toMobileDigits(profile?.phone));
    setFieldErrors({});
    setError("");
    setIsEditing(true);
  };

  const closeEditor = () => {
    setIsEditing(false);
    setForm(EMPTY_FORM);
    setPhoneDigits("");
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    const nextValue = name === "phone" ? fromMobileDigits(value, phoneDigits) : value;
    if (name === "phone") setPhoneDigits(nextValue.slice(1));
    setForm((current) => ({ ...current, [name]: nextValue }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSaving) return;
    const changedFields = readProfileChanges(form, profile);
    if (Object.keys(changedFields).length === 0) {
      setFieldErrors({});
      setError("No hay cambios en el perfil para guardar.");
      return;
    }

    const localErrors = readProfileErrors(form, profile);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setError("");
      setFieldErrorRevision((revision) => revision + 1);
      return;
    }

    const request = beginRequest();
    setIsSaving(true);
    setError("");
    setFieldErrors({});
    try {
      const updatedProfile = await updateProfile(changedFields, request.signal);
      if (!request.isCurrent()) return;
      setProfile(updatedProfile);
      closeEditor();
    } catch (requestError) {
      if (!request.isCurrent()) return;
      const nextFieldErrors = toCamelFieldErrors(getFieldErrors(requestError));
      setFieldErrors(nextFieldErrors);
      if (formFields.some(({ name }) => nextFieldErrors[name])) {
        setFieldErrorRevision((revision) => revision + 1);
      } else {
        setError(getFormErrorMessage(requestError, "No pudimos actualizar tu perfil."));
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) setIsSaving(false);
    }
  };

  const openPasswordDialog = () => {
    setPasswordForm(EMPTY_PASSWORD_FORM);
    setPasswordErrors({});
    setPasswordError("");
    setIsChangingPassword(true);
  };

  const closePasswordDialog = () => {
    setIsChangingPassword(false);
    setPasswordForm(EMPTY_PASSWORD_FORM);
  };

  const handlePasswordChange = (event) => {
    const { name, value } = event.target;
    setPasswordForm((current) => ({ ...current, [name]: value }));
    setPasswordErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    if (isSavingPassword) return;
    const localErrors = readPasswordErrors(passwordForm);
    if (Object.keys(localErrors).length > 0) {
      setPasswordErrors(localErrors);
      setPasswordError("");
      setPasswordRevision((revision) => revision + 1);
      return;
    }

    const request = beginRequest();
    setIsSavingPassword(true);
    setPasswordError("");
    setPasswordErrors({});
    try {
      const updatedProfile = await updateProfile(
        { currentPassword: passwordForm.currentPassword, password: passwordForm.password },
        request.signal,
      );
      if (!request.isCurrent()) return;
      setProfile(updatedProfile);
      closePasswordDialog();
      toast.success("Contraseña actualizada.");
    } catch (requestError) {
      if (!request.isCurrent()) return;
      const nextFieldErrors = toCamelFieldErrors(getFieldErrors(requestError));
      setPasswordErrors(nextFieldErrors);
      if (passwordFields.some(({ name }) => nextFieldErrors[name])) {
        setPasswordRevision((revision) => revision + 1);
      } else {
        setPasswordError(getFormErrorMessage(requestError, "No pudimos cambiar tu contraseña."));
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) setIsSavingPassword(false);
    }
  };

  if (status === "loading") {
    return (
      <section className="account-panel" aria-busy="true">
        <p role="status">Cargando perfil…</p>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="account-panel" aria-labelledby="profile-error-title">
        <h2 id="profile-error-title">Perfil no disponible</h2>
        <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
        <button type="button" className="account-button" onClick={loadProfile}>Reintentar</button>
      </section>
    );
  }

  const fieldIssues = formFields.flatMap(({ name, label }) => fieldErrors[name]
    ? [{ field: name, targetId: "profile-" + name, label, message: fieldErrors[name] }]
    : []);

  const passwordIssues = passwordFields.flatMap(({ name, label }) => passwordErrors[name]
    ? [{ field: name, targetId: "password-" + name, label, message: passwordErrors[name] }]
    : []);

  return (
    <section className="account-panel" aria-labelledby="profile-title">
      <div className="account-panel__heading account-panel__heading--editable">
        <div>
          <p className="account-panel__eyebrow">Datos de la cuenta</p>
          <h2 id="profile-title">Tu perfil</h2>
        </div>
        <div className="account-panel__actions">
          <button ref={editTriggerRef} type="button" className="account-button" onClick={openEditor} aria-haspopup="dialog">
            Editar perfil
          </button>
          <button
            ref={passwordTriggerRef}
            type="button"
            className="account-button account-card__action--secondary"
            onClick={openPasswordDialog}
            aria-haspopup="dialog"
          >
            Cambiar contraseña
          </button>
        </div>
      </div>
      <dl className="account-profile-details account-form__grid">
        {profileFields.map(({ name, label }) => (
          <div key={name}>
            <dt>{label}</dt>
            <dd>{name === "birthDate"
              ? profile.birthDate.split("-").reverse().join("/")
              : name === "phone"
                ? formatChileanMobile(profile.phone) || "Sin indicar"
                : profile[name] || "Sin indicar"}</dd>
          </div>
        ))}
      </dl>

      <Dialog
        open={isEditing}
        title="Editar perfil"
        closeLabel="Cerrar edición de perfil"
        className="account-edit-dialog account-edit-dialog--profile"
        initialFocusSelector="#profile-firstName"
        triggerRef={editTriggerRef}
        closeOnBackdrop={false}
        closeOnEscape={!isSaving}
        showClose={!isSaving}
        onClose={closeEditor}
      >
        <form className="account-form account-form--field-notice" onSubmit={handleSubmit} noValidate>
          <input type="email" name="username" autoComplete="username" value={profile.email} readOnly hidden />
          <FormFieldNotice id={FIELD_NOTICE_ID} issues={fieldIssues} revision={fieldErrorRevision} />
          <div className="account-form__grid">
            {formFields.map((field) => {
              const isPhone = field.name === "phone";
              const describedBy = [isPhone ? PHONE_PREFIX_ID : null, fieldErrors[field.name] ? FIELD_NOTICE_ID : null]
                .filter(Boolean)
                .join(" ") || undefined;
              const formField = (
                <FormField
                  className="account-field"
                  id={"profile-" + field.name}
                  key={field.name}
                  label={field.label}
                  helpText={field.helpText}
                  helpPosition={field.helpPosition}
                >
                  <input
                    name={field.name}
                    type={field.type}
                    value={isPhone ? phoneDigits : form[field.name]}
                    onChange={handleChange}
                    autoComplete={field.autoComplete}
                    inputMode={field.inputMode}
                    maxLength={field.maxLength}
                    placeholder={field.placeholder}
                    readOnly={field.readOnly}
                    aria-readonly={field.readOnly || undefined}
                    disabled={isSaving}
                    aria-invalid={Boolean(fieldErrors[field.name]) || undefined}
                    aria-describedby={describedBy}
                  />
                </FormField>
              );
              return isPhone ? (
                <div className="account-phone-field" key={field.name}>
                  {formField}
                  <span className="account-phone-field__prefix" aria-hidden="true">+56 9</span>
                  <span id={PHONE_PREFIX_ID} className="sr-only">Prefijo +56 9</span>
                </div>
              ) : formField;
            })}
          </div>
          {error ? <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert> : null}
          <div className="account-form__actions">
            <button type="button" className="account-button account-card__action--secondary" onClick={closeEditor} disabled={isSaving}>
              Cancelar
            </button>
            <button type="submit" className="account-button" disabled={isSaving} aria-busy={isSaving}>
              {isSaving ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={isChangingPassword}
        title="Cambiar contraseña"
        closeLabel="Cerrar cambio de contraseña"
        className="account-edit-dialog account-edit-dialog--profile"
        initialFocusSelector="#password-currentPassword"
        triggerRef={passwordTriggerRef}
        closeOnBackdrop={false}
        closeOnEscape={!isSavingPassword}
        showClose={!isSavingPassword}
        onClose={closePasswordDialog}
      >
        <form className="account-form account-form--field-notice" onSubmit={handlePasswordSubmit} noValidate>
          <input type="email" name="username" autoComplete="username" value={profile.email} readOnly hidden />
          <FormFieldNotice id={PASSWORD_NOTICE_ID} issues={passwordIssues} revision={passwordRevision} />
          <div className="account-form__grid">
            {passwordFields.map((field) => (
              <FormField
                className="account-field account-field--wide"
                id={"password-" + field.name}
                key={field.name}
                label={field.label}
              >
                <input
                  name={field.name}
                  type="password"
                  value={passwordForm[field.name]}
                  onChange={handlePasswordChange}
                  autoComplete={field.autoComplete}
                  maxLength={PASSWORD_MAX_LENGTH}
                  disabled={isSavingPassword}
                  aria-invalid={Boolean(passwordErrors[field.name]) || undefined}
                  aria-describedby={passwordErrors[field.name] ? PASSWORD_NOTICE_ID : undefined}
                />
              </FormField>
            ))}
          </div>
          {passwordError ? <InlineAlert variant="request" className="account-message account-message--error">{passwordError}</InlineAlert> : null}
          <div className="account-form__actions">
            <button type="button" className="account-button account-card__action--secondary" onClick={closePasswordDialog} disabled={isSavingPassword}>
              Cancelar
            </button>
            <button type="submit" className="account-button" disabled={isSavingPassword} aria-busy={isSavingPassword}>
              {isSavingPassword ? "Guardando…" : "Guardar contraseña"}
            </button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
