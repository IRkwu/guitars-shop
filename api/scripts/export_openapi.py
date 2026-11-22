from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

API_ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT_PATH = API_ROOT / "docs" / "openapi-snapshot.json"


def _relaunch_as_module() -> int:

    completed = subprocess.run(
        [sys.executable, "-m", "scripts.export_openapi"],
        cwd=API_ROOT,
        check=False,
    )
    return completed.returncode


if __name__ == "__main__" and __package__ in {None, ""}:
    raise SystemExit(_relaunch_as_module())

from app.core import config as config_module  # noqa: E402

OFFLINE_SETTINGS = config_module.Settings(
    app_env="offline",
    database_url=None,
    jwt_secret=None,
    jwt_algorithm="HS256",
    access_token_expire_minutes=30,
    cors_allowed_origins=("http://localhost:5173",),
)


def _offline_load_dotenv(*_: Any, **__: Any) -> bool:

    return False


def _offline_get_settings() -> config_module.Settings:

    return OFFLINE_SETTINGS


config_module.load_dotenv = _offline_load_dotenv
config_module.get_settings = _offline_get_settings

from app.main import create_app  # noqa: E402  (must follow the patches above)


def export_openapi() -> None:

    document = create_app(OFFLINE_SETTINGS).openapi()
    SNAPSHOT_PATH.write_text(
        json.dumps(document, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    print(
        f"Wrote {SNAPSHOT_PATH} (offline; dotenv disabled; database_url=None; lifespan not started)"
    )


if __name__ == "__main__":
    export_openapi()
