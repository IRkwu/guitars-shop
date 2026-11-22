import React, { useState } from "react";
import AppHeader from "../app/components/AppHeader.jsx";
import { Icon } from "@iconify/react";
import "../styles/RegisterUser.css";
import useRegisterUser from "../hooks/useRegisterUser";
import { Link } from "react-router-dom";
import Footer from "../components/Footer";
import { routes } from "../app/routes.js";
import InlineAlert from "../shared/ui/InlineAlert.jsx";
import { getFieldErrors } from "../shared/errors/formErrors.js";
import FormErrorSummary from "../shared/ui/forms/FormErrorSummary.jsx";
import { presentError } from "../shared/errors/errorPresentation.js";
import {
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PERSON_NAME_MAX_LENGTH,
  fromMobileDigits,
  validateEmail,
  validatePersonName,
  validatePhone,
} from "../shared/validation/userFieldRules.js";

const REGISTRATION_FIELD_ID_MAP = Object.freeze({
  first_name: "first_name",
  last_name: "last_name",
  rut: "rut",
  email: "email",
  phone: "phone",
  birth_date: "birth_date",
  password: "password",
});
const REGISTRATION_FIELD_LABELS = Object.freeze({
  first_name: "el nombre",
  last_name: "los apellidos",
  rut: "el RUT",
  email: "el correo electrónico",
  phone: "el teléfono",
  birth_date: "la fecha de nacimiento",
  password: "la contraseña",
});
const REQUIRED_FIELD_ERROR = "Este campo es obligatorio.";

const getSupportedRegistrationErrors = (fieldErrors) => {
  const supportedErrors = Object.create(null);
  for (const [field, message] of Object.entries(fieldErrors ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(REGISTRATION_FIELD_ID_MAP, field)) {
      continue;
    }
    if (typeof message === "string" && message.trim()) {
      supportedErrors[field] = message.trim();
    }
  }
  return supportedErrors;
};

const getRegistrationErrorMessage = (error) => {
  return error
    ? presentError(error, "No se pudo crear la cuenta.", "registration")
    : "";
};

const getRegistrationFieldErrors = (form) => {
  const errors = {};
  const fields = Object.fromEntries(
    Object.keys(REGISTRATION_FIELD_ID_MAP).map((field) => [
      field,
      form.elements.namedItem(field),
    ]),
  );

  if (fields.first_name?.validity.valueMissing) {
    errors.first_name = REQUIRED_FIELD_ERROR;
  } else {
    const nameError = validatePersonName(fields.first_name?.value);
    if (nameError) errors.first_name = nameError;
  }

  if (fields.last_name?.validity.valueMissing) {
    errors.last_name = REQUIRED_FIELD_ERROR;
  } else {
    const nameError = validatePersonName(fields.last_name?.value);
    if (nameError) errors.last_name = nameError;
  }

  if (fields.rut?.validity.valueMissing) {
    errors.rut = REQUIRED_FIELD_ERROR;
  } else if (fields.rut?.validity.patternMismatch) {
    errors.rut = "Ingresa un RUT válido en formato 12345678-9.";
  }

  if (fields.email?.validity.valueMissing) {
    errors.email = REQUIRED_FIELD_ERROR;
  } else {
    const emailError = validateEmail(fields.email?.value);
    if (emailError) errors.email = emailError;
  }

  if (fields.phone?.validity.valueMissing) {
    errors.phone = REQUIRED_FIELD_ERROR;
  } else {
    const phoneError = validatePhone(fromMobileDigits(fields.phone?.value));
    if (phoneError) errors.phone = phoneError;
  }

  if (fields.birth_date?.validity.valueMissing) {
    errors.birth_date = REQUIRED_FIELD_ERROR;
  } else if (fields.birth_date?.validity.rangeUnderflow) {
    errors.birth_date = "La fecha de nacimiento no puede superar los 65 años.";
  } else if (fields.birth_date?.validity.rangeOverflow) {
    errors.birth_date = "Debes tener al menos 13 años.";
  }

  if (fields.password?.validity.valueMissing) {
    errors.password = REQUIRED_FIELD_ERROR;
  } else if (fields.password?.validity.tooShort) {
    errors.password = "La contraseña debe tener al menos 8 caracteres.";
  }

  return errors;
};

const RegisterUser = () => {
  const {
    formData,
    error,
    successMessage,
    status,
    isSubmitting,
    handleChange,
    handleSubmit,
  } = useRegisterUser();
  const [showPassword, setShowPassword] = useState(false);
  const [localFieldErrors, setLocalFieldErrors] = useState({});
  const [fieldErrorRevision, setFieldErrorRevision] = useState(0);
  const registrationError = getRegistrationErrorMessage(error);
  const registrationServerFieldErrors = getSupportedRegistrationErrors(
    getFieldErrors(error, { context: "registration" }),
  );
  const showRegistrationError = registrationError && Object.keys(registrationServerFieldErrors).length === 0;
  const registrationFieldErrors = {
    ...registrationServerFieldErrors,
    ...localFieldErrors,
  };
  const registrationFieldErrorSummaryId = "register-field-errors";
  const getFieldA11yProps = (field) => {
    const hasError = Boolean(registrationFieldErrors[field]);
    return {
      "aria-invalid": hasError ? "true" : undefined,
      "aria-describedby": hasError
        ? registrationFieldErrorSummaryId
        : undefined,
    };
  };
  const describedBy = [
    showRegistrationError ? "register-error" : null,
    Object.keys(registrationFieldErrors).length > 0
      ? registrationFieldErrorSummaryId
      : null,
    isSubmitting ? "register-status" : null,
    successMessage ? "register-success" : null,
  ]
    .filter(Boolean)
    .join(" ") || undefined;

  const togglePasswordVisibility = () => setShowPassword(!showPassword);

  const handleRegisterChange = (event) => {
    const { name } = event.target;
    setLocalFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    handleChange(event);
  };

  const onSubmit = (event) => {
    event.preventDefault();
    const localErrors = getRegistrationFieldErrors(event.currentTarget);
    if (Object.keys(localErrors).length > 0) {
      setLocalFieldErrors(localErrors);
      setFieldErrorRevision((revision) => revision + 1);
      return;
    }

    return void handleSubmit(event);
  };

  const today = new Date();
  const minBirthDate = new Date(today.getFullYear() - 65, today.getMonth(), today.getDate())
    .toISOString()
    .split("T")[0];
  
  const maxBirthDate = new Date(today.getFullYear() - 13, today.getMonth(), today.getDate())
    .toISOString()
    .split("T")[0];

  return (
    <div className="register-page">
      <AppHeader />

      <div className="register-page__container">
        <main id="main-content" tabIndex={-1} className="register-page__main">
          <section className="register-form">
            <div className="register-form__header">
              <Link
                to={routes.login}
                className="register-form__back-link"
                aria-label="Volver a iniciar sesión"
              >
                <Icon
                  className="register-form__back-icon"
                  icon="ic:round-arrow-back"
                  width="24"
                  height="24"
                  aria-hidden="true"
                />
              </Link>
              <h1 className="register-form__title">Crea una cuenta</h1>
            </div>

            <form
              onSubmit={onSubmit}
              className="register-form__body"
              noValidate
              aria-describedby={describedBy}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? (
                <p id="register-status" className="register-form__status" role="status" aria-live="polite">
                  Creando tu cuenta…
                </p>
              ) : null}
              {showRegistrationError ? (
                <InlineAlert
                  id="register-error"
                  variant="request"
                  className="register-form__error"
                >
                  {registrationError}
                </InlineAlert>
              ) : null}
              <FormErrorSummary
                errors={registrationFieldErrors}
                focusKey={Object.keys(localFieldErrors).length ? fieldErrorRevision : error}
                id={registrationFieldErrorSummaryId}
                fieldIdMap={REGISTRATION_FIELD_ID_MAP}
                fieldLabelMap={REGISTRATION_FIELD_LABELS}
                className="register-form__error"
              />
              <div className="register-form__column register-form__column--left">
                <div className="register-form__group">
                  <label htmlFor="first_name" className="register-form__label">Nombre</label>
                  <input
                    id="first_name"
                    name="first_name"
                    type="text"
                    className="register-form__input"
                    placeholder="Nombres"
                    value={formData.first_name}
                    onChange={handleRegisterChange}
                    {...getFieldA11yProps("first_name")}
                    minLength={2}
                    maxLength={PERSON_NAME_MAX_LENGTH}
                    required
                    autoComplete="given-name"
                  />
                </div>

                <div className="register-form__group">
                  <label htmlFor="last_name" className="register-form__label">Apellido</label>
                  <input
                    id="last_name"
                    name="last_name"
                    type="text"
                    className="register-form__input"
                    placeholder="Apellidos"
                    value={formData.last_name}
                    onChange={handleRegisterChange}
                    {...getFieldA11yProps("last_name")}
                    minLength={2}
                    maxLength={PERSON_NAME_MAX_LENGTH}
                    required
                    autoComplete="family-name"
                  />
                </div>

                <div className="register-form__group">
                  <label htmlFor="rut" className="register-form__label">RUT</label>
                  <input
                    id="rut"
                    name="rut"
                    type="text"
                    className="register-form__input"
                    placeholder="12345678-9"
                    value={formData.rut}
                    onChange={handleRegisterChange}
                    {...getFieldA11yProps("rut")}
                    pattern="^\d{7,8}-[\dkK]{1}$"
                    title="Formato válido: 12345678-9 o 12345678-K"
                    minLength={9}
                    maxLength={10}
                    required
                  />
                </div>
              </div>

              <div className="register-form__column register-form__column--right">
                <div className="register-form__group">
                  <label htmlFor="email" className="register-form__label">Correo</label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    className="register-form__input"
                    placeholder="Correo electrónico"
                    value={formData.email}
                    onChange={handleRegisterChange}
                    {...getFieldA11yProps("email")}
                    maxLength={EMAIL_MAX_LENGTH}
                    required
                    autoComplete="email"
                  />
                </div>

                <div className="register-form__row">
                  <div className="register-form__group register-form__group--inline">
                    <label htmlFor="phone" className="register-form__label">Teléfono</label>
                    <div className="register-form__phone">
                      <span className="register-form__phone-prefix" aria-hidden="true">+56 9</span>
                      <span id="phone-prefix" className="sr-only">Prefijo +56 9</span>
                      <input
                        id="phone"
                        name="phone"
                        type="tel"
                        className="register-form__input register-form__phone-input"
                        inputMode="numeric"
                        placeholder="1234 5678"
                        value={formData.phone.slice(1)}
                        onChange={handleRegisterChange}
                        {...getFieldA11yProps("phone")}
                        aria-describedby={registrationFieldErrors.phone ? `phone-prefix ${registrationFieldErrorSummaryId}` : "phone-prefix"}
                        required
                        autoComplete="tel-national"
                      />
                    </div>
                  </div>

                  <div className="register-form__group register-form__group--inline">
                    <label htmlFor="birth_date" className="register-form__label">Fecha nacimiento</label>
                    <input
                      id="birth_date"
                      name="birth_date"
                      type="date"
                      className="register-form__input"
                      value={formData.birth_date}
                      onChange={handleRegisterChange}
                      {...getFieldA11yProps("birth_date")}
                      min={minBirthDate}
                      max={maxBirthDate}
                      required
                    />
                  </div>
                </div>

                <div className="register-form__group">
                  <label htmlFor="password" className="register-form__label">Contraseña</label>
                  <div className="register-form__password-wrapper">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      name="password"
                      value={formData.password}
                      onChange={handleRegisterChange}
                      {...getFieldA11yProps("password")}
                      placeholder="Contraseña"
                      className="register-form__password-input"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={PASSWORD_MAX_LENGTH}
                      required
                    />
                    <button
                      type="button"
                      className="register-form__toggle-button"
                      onClick={togglePasswordVisibility}
                      aria-label={
                        showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                      }
                      aria-pressed={showPassword}
                    >
                      <Icon
                        icon={showPassword ? "octicon:eye-16" : "mdi:eye-off-outline"}
                        width="24"
                        height="24"
                        className="register-form__toggle-icon"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>
              </div>

              <div className="register-form__footer">
                {successMessage ? (
                  <InlineAlert id="register-success" variant="success">
                    {successMessage}
                  </InlineAlert>
                ) : null}
                <button
                  className="register-form__submit-button"
                  type="submit"
                  disabled={isSubmitting || status === "success"}
                  aria-busy={isSubmitting}
                >
                  {isSubmitting ? "Creando cuenta…" : "Registrar"}
                </button>
              </div>
            </form>
          </section>
        </main>

      </div>

      <Footer />
    </div>
  );
};

export default RegisterUser;
