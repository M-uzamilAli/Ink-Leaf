from functools import lru_cache

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # A mistake in the settings is reported without showing the secrets themselves.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    mongo_url: SecretStr = SecretStr("mongodb://127.0.0.1:27017")
    mongo_db: str = "inkleaf"
    # Signs the login cookie. Anyone who has it can log in as anybody, though still not read a diary.
    jwt_secret: SecretStr
    # The address the diary is opened at, such as https://diary.example.com. Several are split by commas.
    origins: str
    # Only for trying it out on your own computer: the cookie then works without HTTPS, and /api/docs is shown.
    local: bool = False
    open_signup: bool = True
    session_days: int = Field(30, ge=1, le=365)
    # How much one person may store.
    quota_mb: int = Field(500, ge=1)

    @field_validator("jwt_secret")
    @classmethod
    def long_enough(cls, secret: SecretStr) -> SecretStr:
        if len(secret.get_secret_value()) < 32:
            raise ValueError("must be at least 32 characters, make one with: openssl rand -hex 32")
        return secret

    @property
    def origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.origins.split(",") if o.strip()]


@lru_cache
def settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
