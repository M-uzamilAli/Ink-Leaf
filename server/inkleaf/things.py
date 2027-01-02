"""
The diary itself: days, photos, recordings and the bookmark. To the server they are all the same, a sealed thing with a
name that says nothing.

Every thing has a mark (ETag) that changes when it does. To change one you must say which mark you last saw. If another
device was quicker the answer is 412, and nothing is overwritten.
"""

import base64
import binascii
import hashlib
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Request, Response
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

from .db import Database, Db, Doc
from .limits import MINUTE, allow
from .session import Conf, User
from .shapes import to_text

router = APIRouter(prefix="/things")

# MongoDB takes up to 16 MB in one piece. Half an hour of talking is about 7.
MAX_BODY = 15 * 1024 * 1024
MAX_ABOUT = 1024
MAX_THINGS = 20_000
# A random start (12 bytes) and a seal (16). Anything shorter was not sealed.
LEAST = 28

type Kind = Literal["day", "photo", "voice", "mark"]
Name = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]


async def _busy(user: User, db: Db) -> Doc:
    await allow(db, f"things|{user['_id']}", 600, MINUTE)
    if "box" not in user:
        raise HTTPException(409, "Shut the diary's secret away first, or nobody could open this again.")
    return user


Writer = Annotated[Doc, Depends(_busy)]


class Listed(BaseModel):
    id: str
    kind: Kind
    etag: str
    size: int
    about: str


class Saved(BaseModel):
    etag: str


def _key(user: Doc, name: str) -> Doc:
    return {"_id": f"{user['_id']}:{name}"}


def _quoted(rev: str) -> str:
    return f'"{rev}"'


CHANGED = HTTPException(412, "This was changed on another device.")


@router.get("")
async def list_things(user: Writer, db: Db) -> list[Listed]:
    """Everything there is, without what is in it. The app compares this with what it has."""
    shown = {"_id": 0, "id": 1, "kind": 1, "rev": 1, "size": 1, "about": 1}
    return [
        Listed(id=t["id"], kind=t["kind"], etag=_quoted(t["rev"]), size=t["size"], about=to_text(t["about"]))
        async for t in db.things.find({"user": user["_id"]}, shown).hint("list")
    ]


@router.get("/{name}", response_class=Response)
async def read_thing(name: Name, user: Writer, db: Db) -> Response:
    found = await db.things.find_one(_key(user, name))
    if not found:
        raise HTTPException(404, "Nothing here by that name.")
    headers = {"ETag": _quoted(found["rev"]), "X-Kind": found["kind"], "X-About": to_text(found["about"])}
    return Response(found["body"], media_type="application/octet-stream", headers=headers)


async def _room(db: Database, user: Doc, name: str, size: int, quota: int) -> None:
    steps = [{"$match": {"user": user["_id"], "id": {"$ne": name}}}, {"$group": {"_id": None, "n": {"$sum": 1}, "size": {"$sum": "$size"}}}]
    async for used in await db.things.aggregate(steps, hint="list"):
        if used["size"] + size > quota or used["n"] >= MAX_THINGS:
            raise HTTPException(507, "There is no more room in this account.")


@router.put("/{name}")
async def write_thing(
    name: Name,
    request: Request,
    response: Response,
    user: Writer,
    db: Db,
    s: Conf,
    x_kind: Annotated[Kind, Header()],
    x_about: Annotated[str, Header(max_length=2 * MAX_ABOUT)],
    if_match: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Saved:
    """New things come with `If-None-Match: *`, changed ones with `If-Match` and the mark they had."""
    if (if_match is None) == (if_none_match is None) or if_none_match not in (None, "*"):
        raise HTTPException(428, "Say If-None-Match: * for something new, or If-Match with the ETag it had.")
    try:
        about = base64.b64decode(x_about, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "X-About must be base64.") from None
    body = await request.body()
    if not LEAST <= len(about) <= MAX_ABOUT or not LEAST <= len(body) <= MAX_BODY:
        raise HTTPException(422, "That does not look sealed, or is too large.")

    size = len(body) + len(about)
    await _room(db, user, name, size, s.quota_mb * 1024 * 1024)
    rev = hashlib.sha256(b"|".join([x_kind.encode(), hashlib.sha256(about).digest(), body])).hexdigest()[:32]
    thing = {"user": user["_id"], "id": name, "kind": x_kind, "rev": rev, "size": size, "about": about, "body": body}
    key = _key(user, name)
    if if_match is None:
        try:
            await db.things.insert_one(key | thing)
            written = True
        except DuplicateKeyError:
            written = False
    else:
        written = (await db.things.replace_one(key | {"rev": if_match.strip('"')}, thing)).matched_count == 1
    # Sent twice because the first answer got lost: it is already here, so all is well.
    if not written and not await db.things.find_one(key | {"rev": rev}, {"_id": 1}):
        raise CHANGED
    response.headers["ETag"] = _quoted(rev)
    return Saved(etag=_quoted(rev))


@router.delete("/{name}", status_code=204)
async def delete_thing(name: Name, user: Writer, db: Db, if_match: Annotated[str, Header()]) -> None:
    key = _key(user, name)
    if (await db.things.delete_one(key | {"rev": if_match.strip('"')})).deleted_count:
        return
    # Already gone is just as good.
    if await db.things.find_one(key, {"_id": 1}):
        raise CHANGED
