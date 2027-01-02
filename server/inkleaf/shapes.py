"""What the app sends and gets back. All bytes travel as base64."""

import base64
import binascii
import re
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, model_validator


def _from_text(value: object) -> bytes:
    if not isinstance(value, str):
        raise ValueError("must be base64 text")
    try:
        return base64.b64decode(value, validate=True)
    except binascii.Error:
        raise ValueError("must be base64 text") from None


def _sized(least: int, most: int):
    def check(value: bytes) -> bytes:
        if not least <= len(value) <= most:
            raise ValueError(f"must be {least} to {most} bytes" if least != most else f"must be {least} bytes")
        return value

    return AfterValidator(check)


_from = BeforeValidator(_from_text, json_schema_input_type=str)
Salt = Annotated[bytes, _from, _sized(16, 16)]
Iv = Annotated[bytes, _from, _sized(12, 12)]
# The diary's secret is 32 bytes, and sealing adds 16.
SealedSecret = Annotated[bytes, _from, _sized(48, 48)]
Proof = Annotated[bytes, _from, _sized(32, 32)]
Rounds = Annotated[int, Field(ge=600_000, le=5_000_000)]
Username = Annotated[str, BeforeValidator(lambda v: v.strip().lower() if isinstance(v, str) else v), Field(pattern=r"^[a-z0-9][a-z0-9._-]{2,29}$")]
LockId = Annotated[str, Field(pattern=r"^[0-9a-f-]{36}$")]


class Shape(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Box(Shape):
    """The diary's secret, shut away behind a password or a code. Only the app can open it."""

    salt: Salt
    rounds: Rounds
    iv: Iv
    data: SealedSecret


class Login(Shape):
    """Shows that someone knows the password or the code, without saying what it is."""

    salt: Salt
    rounds: Rounds
    proof: Proof


class Way(Shape):
    """One way in: the login for the server, and the box for the app."""

    login: Login
    box: Box

    @model_validator(mode="after")
    def apart(self) -> Self:
        # With the same salt the login would be the very key that opens the box.
        if self.login.salt == self.box.salt:
            raise ValueError("login and box need salts of their own")
        return self


class Register(Shape):
    username: Username
    lock_id: LockId
    password: Way
    code: Way


class AskSalt(Shape):
    username: Username


class SignIn(Shape):
    username: Username
    proof: Proof


class NewPassword(Shape):
    proof: Proof
    password: Way


class NewCode(Shape):
    proof: Proof
    code: Way


class Recover(Shape):
    username: Username
    proof: Proof
    password: Way


class Sure(Shape):
    proof: Proof


def to_text(data: bytes) -> str:
    return base64.b64encode(data).decode()


# Plain addresses only. Nothing in here can start a new line in the letter.
Email = Annotated[str, BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v), Field(max_length=254, pattern=r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")]
Code = Annotated[str, BeforeValidator(lambda v: re.sub(r"[\s-]", "", v).upper() if isinstance(v, str) else v), Field(pattern=r"^[A-Z0-9]{8}$")]


class NewEmail(Shape):
    proof: Proof
    email: Email


class ConfirmEmail(Shape):
    code: Code
    box: Box


class EmailCode(Shape):
    username: Username
    code: Code


class FinishRecovery(EmailCode):
    password: Way


class RecoveryKey(BaseModel):
    """What the app shuts the diary's secret away with, for the email way in."""

    key: str


class Salted(BaseModel):
    salt: str
    rounds: int


class BoxBack(BaseModel):
    salt: str
    rounds: int
    iv: str
    data: str


class Lock(BaseModel):
    """What another device needs to open the diary with the same password."""

    id: str
    password: BoxBack
    code: BoxBack


class Account(BaseModel):
    username: str
    # Set when a code sent there can open the diary.
    email: str | None
    lock: Lock


class Opened(BaseModel):
    lock_id: str
    box: BoxBack
    key: str
