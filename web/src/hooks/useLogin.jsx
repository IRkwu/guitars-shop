import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/hooks/useAuth.js";
import { routeBuilders, routes } from "../app/routes.js";
import { presentError } from "../shared/errors/errorPresentation.js";

const getIntendedPath = (from) => {
  if (
    !from ||
    typeof from.pathname !== "string" ||
    !from.pathname.startsWith("/") ||
    from.pathname.startsWith("//")
  ) {
    return null;
  }

  return `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`;
};

const useLogin = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isSubmitting, refreshSession, status, user } = useAuth();
  const canSubmit =
    !user &&
    (status === "anonymous" || status === "unavailable") &&
    !isSubmitting;

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const [error, setError] = useState("");
  const [mensajeExito, setMensajeExito] = useState("");
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const [retryError, setRetryError] = useState("");

  useEffect(() => {
    if (!user || status !== "authenticated" || isSubmitting) return;

    const intendedPath = getIntendedPath(location.state?.from);
    const defaultPath = user.role === "admin"
      ? routeBuilders.admin("users")
      : routes.home;
    navigate(intendedPath ?? defaultPath, { replace: true });
  }, [isSubmitting, location.state, navigate, status, user]);

  const handleRetrySession = useCallback(async () => {
    if (isRetryingSession || isSubmitting) return;

    setIsRetryingSession(true);
    setRetryError("");
    try {
      await refreshSession();
    } catch (retryFailure) {
      if (retryFailure?.status !== 401) {
        setRetryError(
          presentError(
            retryFailure,
            "No fue posible comprobar la sesión.",
            "session_retry",
          ),
        );
      }
    } finally {
      setIsRetryingSession(false);
    }
  }, [isRetryingSession, isSubmitting, refreshSession]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async () => {
    if (!canSubmit) {
      const message =
        status === "unavailable"
          ? "La sesión no está disponible temporalmente."
          : "Espera a que termine la operación de autenticación.";
      setError(message);
      return [null, message];
    }

    try {
      const user = await login(formData.email, formData.password);
      setMensajeExito("Inicio de sesión exitoso");
      setError("");
      return [user, null];

    } catch (err) {
      const errorMessage = presentError(
        err,
        "Error inesperado al iniciar sesión.",
        "login",
      );
      setError(errorMessage);
      setMensajeExito("");
      return [null, errorMessage, err];
    }
  };

  return {
    formData,
    error,
    mensajeExito,
    handleChange,
    handleSubmit,
    isSubmitting,
    canSubmit,
    handleRetrySession,
    status,
    user,
    isRetryingSession,
    retryError,
    refreshSession,
  };
};

export default useLogin;
