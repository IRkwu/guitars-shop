import { Component } from "react";
import { routes } from "../../app/routes.js";
import { AppError, normalizeRequestId } from "../errors/AppError.js";

const getSafeRequestId = (error) => {
  return error instanceof AppError ? normalizeRequestId(error.requestId) : null;
};

const getSafeDeveloperError = (error) => {
  const name =
    error instanceof Error && typeof error.name === "string" && error.name.trim()
      ? error.name.trim()
      : "UnknownError";
  const code =
    error instanceof AppError &&
    typeof error.code === "string" &&
    error.code.trim()
      ? error.code.trim()
      : null;
  const requestId = getSafeRequestId(error);

  return {
    name,
    ...(code ? { code } : {}),
    ...(requestId ? { requestId } : {}),
  };
};

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      requestId: null,
      retryCount: 0,
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      requestId: getSafeRequestId(error),
    };
  }

  componentDidCatch(error) {
    console.error("Unhandled render error", getSafeDeveloperError(error));
  }

  handleRetry = () => {
    this.setState((state) => ({
      hasError: false,
      requestId: null,
      retryCount: state.retryCount + 1,
    }));
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const isRecurring = this.state.retryCount > 0;

    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="error-boundary-fallback"
        role="alert"
        aria-labelledby="error-boundary-title"
      >
        <h1 id="error-boundary-title">No pudimos mostrar esta vista</h1>
        <p>
          Ocurrió un problema al mostrar la aplicación. Reintenta para volver a
          cargarla.
        </p>
        {this.state.requestId && (
          <p>
            ID de solicitud para soporte: <code>{this.state.requestId}</code>
          </p>
        )}
        <button type="button" onClick={this.handleRetry}>
          Reintentar
        </button>
        {isRecurring && (
          <a href={routes.home}>Volver al inicio</a>
        )}
      </main>
    );
  }
}
