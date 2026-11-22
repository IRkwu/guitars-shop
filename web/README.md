# Guitars Shop — Web

Aplicación web en React 19 y Vite: tienda, personalizador de guitarras, cuenta de usuario y panel de administración. Consume la API versionada de `../api`.

## Requisitos

- Node.js 20 o superior.
- pnpm (único gestor de paquetes del proyecto).
- La API en ejecución para las sesiones, el catálogo y las compras.

## Configuración

Copia `.env.example` a `.env`. La única variable es `VITE_API_BASE_URL`, por ejemplo `http://localhost:8000`. Lo que empieza con `VITE_` queda incluido en el código del navegador, así que nunca pongas secretos ahí.

## Scripts

```powershell
pnpm install
pnpm dev       # servidor de desarrollo en http://localhost:5173
pnpm build     # compilación de producción en dist/
pnpm lint      # ESLint
```

## Tests

```powershell
node --test tests/<archivo>.test.mjs
```

Los tests `*.browser.test.mjs` abren un navegador real y necesitan la API y la web levantadas. Guardan sus capturas en `test-results/`.
