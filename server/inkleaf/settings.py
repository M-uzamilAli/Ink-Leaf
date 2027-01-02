from functools import lru_cache
from typing import Literal, Self

from pydantic import Field, SecretStr, field_validator, model_validator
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

    # For getting back in by email. Without a host that way in is simply not offered.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    # `starttls` goes with port 587, `tls` with port 465. `off` is only for trying it out.
    smtp_security: Literal["starttls", "tls", "off"] = "starttls"
    mail_from: str = ""
    # Opens the boxes of those who chose the email way in. Losing it breaks that way in for all of them.
    recovery_key: SecretStr = SecretStr("")

    @field_validator("jwt_secret")
    @classmethod
    def long_enough(cls, secret: SecretStr) -> SecretStr:
        if len(secret.get_secret_value()) < 32:
            raise ValueError("must be at least 32 characters, make one with: openssl rand -hex 32")
        return secret

    @model_validator(mode="after")
    def mail_complete(self) -> Self:
        if self.smtp_host:
            if "@" not in self.mail_from:
                raise ValueError("MAIL_FROM is needed to send email")
            if len(self.recovery_key.get_secret_value()) < 32 or self.recovery_key == self.jwt_secret:
                raise ValueError("RECOVERY_KEY must be at least 32 characters and a secret of its own, make one with: openssl rand -hex 32")
            if self.smtp_security == "off" and self.smtp_user:
                raise ValueError("SMTP_SECURITY=off would send the email password readably")
        return self

    @property
    def origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.origins.split(",") if o.strip()]


@lru_cache
def settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
