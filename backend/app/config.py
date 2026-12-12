from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    vision_provider: str = "auto"
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    jwt_secret: str = "lookloop-dev-secret-change-me"
    database_url: str = f"sqlite:///{ROOT_DIR / 'backend' / 'data' / 'lookloop.db'}"
    upload_dir: str = str(ROOT_DIR / "backend" / "uploads")
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
if settings.database_url.startswith("sqlite:///"):
    db_path = Path(settings.database_url.replace("sqlite:///", "", 1))
    if not db_path.is_absolute():
        db_path = ROOT_DIR / "backend" / db_path
    db_path.parent.mkdir(parents=True, exist_ok=True)
