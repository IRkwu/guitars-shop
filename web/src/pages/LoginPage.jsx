import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import useLogin from "../hooks/useLogin";
import AppHeader from "../app/components/AppHeader.jsx";
import "../styles/LoginPage.css";
import Footer from "../components/Footer";
import { routes } from "../app/routes.js";
import LoadingScreen from "../shared/ui/LoadingScreen.jsx";
import InlineAlert from "../shared/ui/InlineAlert.jsx";
import FormErrorSummary from "../shared/ui/forms/FormErrorSummary.jsx";
import { REGISTRATION_SUCCESS_MESSAGE } from "../features/auth/model/registrationMessages.js";

const LOGIN_FIELD_ID_MAP = Object.freeze({
  email: "email",
  password: "password",
});
const LOGIN_FIELD_LABELS = Object.freeze({
  email: "correo",
  password: "contraseña",
});

const getLoginFieldErrors = (form) => {
  const errors = {};
  const email = form.elements.namedItem("email");
  const password = form.elements.namedItem("password");

  if (email?.validity.valueMissing) {
    errors.email = "Este campo es obligatorio.";
  } else if (email?.validity.typeMismatch) {
    errors.email = "Ingresa un correo electrónico válido.";
  }

  if (password?.validity.valueMissing) {
    errors.password = "Este campo es obligatorio.";
  }

  return errors;
};

export default function LoginPage() {
  const location = useLocation();
  const {
    formData,
    error,
    handleChange,
    handleSubmit,
    handleRetrySession,
    isSubmitting,
    isRetryingSession,
    canSubmit,
    retryError,
    status,
    user,
  } = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldErrorRevision, setFieldErrorRevision] = useState(0);
  const registrationSuccess = location.state?.registrationSuccess === true;

  const togglePasswordVisibility = () => {
    setShowPassword(!showPassword);
  };

  const handleLoginChange = (event) => {
    const { name } = event.target;
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    handleChange(event);
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    const localErrors = getLoginFieldErrors(event.currentTarget);
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setFieldErrorRevision((revision) => revision + 1);
      return;
    }

    setFieldErrors({});
    const [user, err] = await handleSubmit();

    if (err) {
      toast.error(err);
      return;
    }

    if (user) {
      toast.success("Inicio de sesión exitoso");
    }
  };

  if (status === "checking") {
    return <LoadingScreen message="Comprobando tu sesión..." />;
  }

  if (user && status === "authenticated") {
    return <LoadingScreen message="Redirigiendo a tu cuenta..." />;
  }

  const hasRetainedUnavailableSession = Boolean(user) && status === "unavailable";

  return (
    <div className="login-page__container">
      <AppHeader />

      <main id="main-content" tabIndex={-1} className="login-page__main">
        <section className="login-form">
          {registrationSuccess ? (
            <InlineAlert id="registration-success" variant="success">
              {REGISTRATION_SUCCESS_MESSAGE}
            </InlineAlert>
          ) : null}
          {hasRetainedUnavailableSession ? (
            <>
              <h1 className="login-form__title">Recuperar sesión</h1>
              <p role="status" aria-live="polite">
                Tu sesión existe, pero no podemos comprobar el servicio ahora.
                Reintenta para continuar sin cerrar tu cuenta.
              </p>
              {retryError && (
                <InlineAlert id="login-retry-error" variant="request">
                  {retryError}
                </InlineAlert>
              )}
              <button
                type="button"
                className="login-form__retry-button"
                onClick={() => void handleRetrySession()}
                disabled={isSubmitting || isRetryingSession}
                aria-busy={isRetryingSession}
              >
                {isRetryingSession ? "Comprobando..." : "Reintentar sesión"}
              </button>
              <Link className="login-form__register-link" to={routes.catalog}>
                Volver al catálogo
              </Link>
            </>
          ) : (
            <>
              <h1 className="login-form__title">Inicia sesión</h1>
              <div className="login-form__register-text">
                ¿No tienes una cuenta?{" "}
                <Link className="login-form__register-link" to={routes.register}>
                  Regístrate
                </Link>
              </div>

              {status === "unavailable" && (
                <InlineAlert id="login-session-unavailable" variant="request">
                  No fue posible comprobar tu sesión. Puedes iniciar sesión nuevamente.
                </InlineAlert>
              )}

              <form onSubmit={handleLogin} noValidate>
                <FormErrorSummary
                  errors={fieldErrors}
                  focusKey={fieldErrorRevision}
                  id="login-field-errors"
                  fieldIdMap={LOGIN_FIELD_ID_MAP}
                  fieldLabelMap={LOGIN_FIELD_LABELS}
                  className="login-form__field-notice"
                  requiredPrefix="Ingresa"
                />
                <label className="login-form__label" htmlFor="email">
                  Correo
                </label>
                <input
                  id="email"
                  className="login-form__input"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleLoginChange}
                  placeholder="usuario@ejemplo.cl"
                  autoComplete="email"
                  required
                  disabled={isSubmitting || isRetryingSession}
                  aria-describedby={fieldErrors.email ? "login-field-errors" : error ? "login-error" : undefined}
                  aria-invalid={fieldErrors.email ? "true" : undefined}
                />

                <label className="login-form__label" htmlFor="password">
                  Contraseña
                </label>

                <div className="login-form__password-wrapper">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    value={formData.password}
                    onChange={handleLoginChange}
                    placeholder="Contraseña"
                    className="login-form__password-input"
                    autoComplete="current-password"
                    required
                    disabled={isSubmitting || isRetryingSession}
                    aria-describedby={fieldErrors.password ? "login-field-errors" : error ? "login-error" : undefined}
                    aria-invalid={fieldErrors.password ? "true" : undefined}
                  />
                  <button
                    type="button"
                    className="login-form__toggle-button"
                    onClick={togglePasswordVisibility}
                    disabled={isSubmitting || isRetryingSession}
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    <Icon
                      icon={showPassword ? "octicon:eye-16" : "mdi:eye-off-outline"}
                      width="24"
                      height="24"
                      className="login-form__toggle-icon"
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {error && (
                  <InlineAlert id="login-error" className="login-form__error" variant="validation">
                    {error}
                  </InlineAlert>
                )}
                <button
                  className="login-form__submit-button"
                  type="submit"
                  disabled={!canSubmit || isRetryingSession}
                  aria-busy={isSubmitting}
                >
                  {isSubmitting ? "Ingresando..." : "Iniciar sesión"}
                </button>
              </form>
            </>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
