"""The login cookie: a signed note (JWT) saying who this is. Scripts on the page cannot read it."""

import time
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException, Request, Response

from .db import Db, Doc
from .settings import Settings, settings

Conf = Annotated[Settings, Depends(settings)]


def cookie_name(s: Settings) -> str:
    # Browsers take a __Host- cookie only over HTTPS, and never from a neighbouring address.
    return "ink-leaf" if s.local else "__Host-ink-leaf"


# After coming in with a code by email, the password can be replaced for this long without knowing the old one.
BY_CODE = 60 * 60


def sign_in(response: Response, user: Doc, s: Settings, *, code_until: float = 0) -> None:
    now = datetime.now(UTC)
    # Without an address the cookie is the only way back in, so it lasts as long as browsers allow.
    age = timedelta(days=s.session_days if "email" in user else 400)
    note = {"sub": str(user["_id"]), "ver": user["session"], "iat": now, "exp": now + age}
    if code_until:
        note["code"] = int(code_until)
    token = jwt.encode(note, s.jwt_secret.get_secret_value(), algorithm="HS256")
    response.set_cookie(
        cookie_name(s), token, max_age=int(age.total_seconds()), path="/", secure=not s.local, httponly=True, samesite="strict"
    )


def sign_out(response: Response, s: Settings) -> None:
    response.delete_cookie(cookie_name(s), path="/", secure=not s.local, httponly=True, samesite="strict")


async def _whoever(request: Request, db: Db, s: Conf) -> Doc:
    refused = HTTPException(401, "Log in first.")
    try:
        note = jwt.decode(
            request.cookies.get(cookie_name(s), ""),
            s.jwt_secret.get_secret_value(),
            algorithms=["HS256"],
            options={"require": ["sub", "ver", "exp"]},
        )
        who = ObjectId(note["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise refused from None
    # `session` goes up when the password changes, which makes every older cookie worthless.
    user = await db.users.find_one({"_id": who, "session": note["ver"]})
    if not user:
        raise refused
    until = note.get("code", 0)
    user["code_until"] = until if until > time.time() else 0
    return user


User = Annotated[Doc, Depends(_whoever)]
