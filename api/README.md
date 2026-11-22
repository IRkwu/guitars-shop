# Guitars Shop — API

API REST en FastAPI. Expone un contrato versionado bajo `/api/v1` con sesión en cookie y protección CSRF.

## Requisitos

- Python 3.12 o superior.
- PostgreSQL.
- Opcional: un bucket privado de Cloudflare R2 para la galería de fotos.

## Configuración

Copia `.env.example` a `.env` y completa los valores. No subas nunca `.env` al repositorio.

| Variable | Uso |
|---|---|
| `APP_ENV` | `development`, `test` o `production`. En `production` las cookies son `Secure`. |
| `DATABASE_URL` | Conexión a PostgreSQL. |
| `JWT_SECRET`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES` | Firma y duración de la sesión. |
| `CORS_ALLOWED_ORIGINS` | Orígenes permitidos (lista explícita, sin comodines). |
| `CATALOG_MEDIA_PROVIDER`, `R2_*`, `CATALOG_MEDIA_PUBLIC_BASE_URL` | Galería en R2. Con `disabled`, la galería queda desactivada. |

Detrás de un proxy inverso, ejecuta uvicorn con `--proxy-headers` y `--forwarded-allow-ips`, porque el límite de intentos se calcula por IP.

## Instalación

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Base de datos y arranque

```powershell
.venv\Scripts\python.exe -m alembic upgrade head                            # crea o actualiza el esquema
.venv\Scripts\python.exe -m alembic revision --autogenerate -m "descripción"  # crea una migración nueva
.venv\Scripts\python.exe -m scripts.local_database serve --env-file .env     # levanta la API en http://127.0.0.1:8000
```

`scripts.seed_catalog --apply` exige `DATABASE_ACTIVATION_APPROVED=1` en el proceso, para no modificar la base por accidente.

## Calidad

```powershell
.venv\Scripts\python.exe -m unittest discover -s tests
```
