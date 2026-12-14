"""설정. backend/.env 또는 환경변수에서 읽습니다. 키·접속 정보는 코드에 쓰지 않습니다 (AGENTS Code Review Rules)."""

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
# 계산 기준값 한 곳 (NFR-06). 저장소 맨 위 config/config.json
DEFAULT_CONFIG = Path(__file__).resolve().parents[2] / "config" / "config.json"


def _load_env_file(path: Path) -> None:
    """KEY=VALUE 줄만 읽는 간단한 .env 로더. 이미 있는 환경변수는 덮어쓰지 않습니다."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


@dataclass(frozen=True)
class Settings:
    database_url: str
    allowed_origins: list[str]
    data_source: str
    required_steps_per_side: int
    max_steps_per_batch: int
    max_events_per_batch: int
    rules: dict  # config.json 전체
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    consent_version: str = ""
    change_notice_secret: str = ""
    demo_asset_ids: frozenset[str] = frozenset()
    deletion_challenge_secret: str = ""
    openai_api_key: str = field(default="", repr=False)  # 로그·repr에 나오지 않게
    openai_model: str = ""


def load_rules() -> dict:
    path = Path(os.environ.get("CONFIG_PATH") or DEFAULT_CONFIG)
    if not path.exists():
        raise RuntimeError(f"기준값 파일이 없습니다: {path} (config/README.md)")
    return json.loads(path.read_text(encoding="utf-8"))


def load_settings() -> Settings:
    _load_env_file(ENV_FILE)
    source = os.environ.get("DATA_SOURCE", "real")
    if source not in ("real", "demo", "simulated"):
        raise RuntimeError(f"DATA_SOURCE는 real · demo · simulated 중 하나여야 합니다: {source!r}")
    rules = load_rules()
    return Settings(
        database_url=os.environ.get("DATABASE_URL", ""),
        allowed_origins=[
            o.strip()
            for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
            if o.strip()
        ],
        data_source=source,
        # 아래 값은 모두 config.json에서 읽습니다 (NFR-06). .env로 바꾸지 않습니다.
        required_steps_per_side=rules["analysis"]["required_steps_per_side"],
        max_steps_per_batch=rules["sync"]["max_steps_per_batch"],
        max_events_per_batch=rules["sync"]["max_events_per_batch"],
        rules=rules,
        supabase_url=os.environ.get("SUPABASE_URL", ""),
        supabase_publishable_key=os.environ.get("SUPABASE_PUBLISHABLE_KEY", ""),
        consent_version=os.environ.get("VISITOR_CONSENT_VERSION", ""),
        change_notice_secret=os.getenv("CHANGE_NOTICE_SECRET", ""),
        deletion_challenge_secret=os.getenv("DELETION_CHALLENGE_SECRET", ""),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        openai_model=os.getenv("OPENAI_MODEL", "").strip(),
        demo_asset_ids=frozenset(asset.strip() for asset in os.getenv("DEMO_ASSET_IDS", "").split(",") if asset.strip()),
    )


settings = load_settings()
