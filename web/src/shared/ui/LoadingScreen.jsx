export default function LoadingScreen({ message = "Cargando..." }) {
  return (
    <main id="main-content" tabIndex={-1} className="loading-screen" aria-busy="true" aria-live="polite">
      <p role="status">{message}</p>
    </main>
  );
}
