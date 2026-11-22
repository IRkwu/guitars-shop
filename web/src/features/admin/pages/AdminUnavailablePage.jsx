const copyByResource = {
  catalog: {
    label: "Catálogo",
    title: "Colecciones del catálogo no disponibles",
    message: "La API actual expone mutaciones del catálogo dirigidas por código, pero no una lectura canónica de la colección administrativa. Esta pantalla no inventa una.",
  },
  components: {
    label: "Componentes",
    title: "Colecciones de componentes no disponibles",
    message: "La API actual expone mutaciones de componentes dirigidas por código, pero no una lectura canónica de la colección administrativa. Esta pantalla no inventa una.",
  },
  shipments: {
    label: "Envíos",
    title: "Colección de envíos no disponible",
    message: "La API expone actualizaciones de estado mediante /api/v1/admin/shipments/{shipment_id}, usando únicamente identificadores opacos de envío. No expone una lectura de la colección de envíos ni una mutación dirigida por código.",
  },
};

export default function AdminUnavailablePage({ resource = "catalog" }) {
  const copy = copyByResource[resource] ?? copyByResource.catalog;
  return (
    <section className="admin-panel" aria-labelledby="admin-unavailable-title">
      <p className="admin-panel__eyebrow">Límite de la API canónica · {copy.label}</p>
      <h2 id="admin-unavailable-title">{copy.title}</h2>
      <p className="admin-message">{copy.message}</p>
    </section>
  );
}
