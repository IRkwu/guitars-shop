# Guitars Shop

Tienda online de guitarras con un personalizador para armar una guitarra pieza por pieza, validando la compatibilidad entre cuerpo, mástil, clavijero, puente, pastillas y electrónica.

> Basado en un proyecto universitario desarrollado en equipo ([API original](https://github.com/EliasSoto/api_guitars) · [web original](https://github.com/EliasSoto/web_guitars)). Esta versión toma ese proyecto como punto de partida y lo rehace por completo.

## Funcionalidades

- **Catálogo:** búsqueda, filtros, ficha de producto con galería de fotos y reseñas de compradores.
- **Personalizador:** armado por etapas con vista exterior y técnica, reglas de compatibilidad, precio estimado y borradores guardados.
- **Compra:** carrito, checkout con dirección de envío, pedidos, seguimiento de envíos y comprobante en PDF.
- **Cuenta:** perfil, direcciones, favoritos, reseñas y borradores del personalizador.
- **Administración:** editor guiado del catálogo con revisiones y publicación, galería de fotos en Cloudflare R2, disponibilidad de productos, pedidos y gestión de usuarios por rol.
- **Seguridad:** sesión en cookie HttpOnly con protección CSRF, límite de intentos de inicio de sesión, revocación de sesiones al cerrar sesión o cambiar la contraseña, y precios y stock calculados en el servidor.

## Stack

| Parte | Tecnologías |
|---|---|
| `api/` | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL, Cloudflare R2 (boto3), unittest, Ruff |
| `web/` | React 19, Vite 6, React Router 7, CSS Modules, `node --test`, ESLint |

## Estructura

```
api/   API REST versionada en /api/v1 (detalles en api/README.md)
web/   Aplicación web (detalles en web/README.md)
```

## Puesta en marcha local

Requisitos: Python 3.12+, Node.js 20+, pnpm y una base de datos PostgreSQL.

1. **API:** configura `api/.env` a partir de `api/.env.example`, instala las dependencias y levántala (ver `api/README.md`). Queda en `http://localhost:8000`.
2. **Web:** configura `web/.env` a partir de `web/.env.example`, instala las dependencias con `pnpm install` y ejecuta `pnpm dev`. Queda en `http://localhost:5173`.
