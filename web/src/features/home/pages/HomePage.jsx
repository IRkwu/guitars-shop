import { Link } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import { routes } from "../../../app/routes.js";
import Footer from "../../../components/Footer.jsx";
import PageShell from "../../../shared/ui/layout/PageShell.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import ProductCard from "../../catalog/components/ProductCard.jsx";
import { isCatalogUnavailableError, useCatalog } from "../../catalog/hooks/useCatalog.js";
import density from "../../catalog/styles/TallerDensity.module.css";
import "../../catalog/styles/catalog.css";
import styles from "./HomePage.module.css";

const FEATURED_FILTERS = Object.freeze({ search: "", sort: "featured", page: 1 });

export default function HomePage() {
  const { items, status, error, reload } = useCatalog(FEATURED_FILTERS);
  const preview = items.slice(0, 5);

  return (
    <div className="catalog-shell">
      <AppHeader />
      <PageShell className={`${styles.page} ${density.page}`} aria-labelledby="home-title">
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.copy}>
            <p className={styles.eyebrow}>Guitarras y componentes</p>
            <h1 id="home-title">
              Encuentra tu próxima guitarra.
              <br />
              O arma la que tienes en mente.
            </h1>
            <p className={styles.description}>
              Explora el catálogo de guitarras completas o elige qué lleva la tuya, desde el cuerpo hasta las pastillas.
            </p>
            <div className={styles.actions}>
              <Link className={styles.primaryAction} to={routes.customizer}>
                Arma tu guitarra
              </Link>
              <Link className={styles.secondaryAction} to={routes.catalog}>
                Explora el catálogo
              </Link>
            </div>
          </div>
        </section>

        <section
          className={styles.collection}
          aria-labelledby="home-collection-title"
          aria-busy={status === "loading"}
        >
          <div className={styles.collectionHeading}>
            <div>
              <p className={styles.eyebrow}>También listas para tocar</p>
              <h2 id="home-collection-title">Encuentra tu próxima guitarra</h2>
            </div>
            <Link to={routes.catalog}>Ver colección</Link>
          </div>
          {status === "loading" ? <p role="status">Cargando colección…</p> : null}
          {status === "error" ? (
            <InlineAlert variant="request" className="catalog-state">
              <h3>
                {isCatalogUnavailableError(error)
                  ? "Colección no disponible"
                  : "No se pudo cargar la colección"}
              </h3>
              <p>Puedes seguir personalizando tu guitarra o volver a intentarlo.</p>
              <button type="button" onClick={reload}>
                Reintentar
              </button>
            </InlineAlert>
          ) : null}
          {status === "success" && preview.length === 0 ? (
            <p role="status">
              Todavía no hay guitarras disponibles. Puedes crear tu propia configuración.
            </p>
          ) : null}
          {status === "success" && preview.length > 0 ? (
            <div className={`catalog-grid ${density.grid}`}>
              {preview.map((product) => (
                <ProductCard key={product.code} product={product} />
              ))}
            </div>
          ) : null}
        </section>
      </PageShell>
      <Footer />
    </div>
  );
}
