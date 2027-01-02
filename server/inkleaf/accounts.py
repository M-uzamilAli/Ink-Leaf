"""
Accounts. One begins without a name or a password, and belongs to the browser that began it. An email address makes it
reachable from elsewhere, and only then can it have a password.

The password and the recovery code never come here, only proof that someone knows them.
"""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response
from pymongo import ReturnDocument

from .db import Database, Db, Doc
from .limits import HOUR, MINUTE, address, allow, forget
from .server_key import key_for
from .session import Conf, User, sign_in, sign_out
from .settings import Settings
from .shapes import (
    Account, Address, BoxBack, FirstBox, FirstPassword, Lock, Login, NewCode, NewPassword, Recover, Salted, ServerBox, SignIn, Sure, Way, to_text,
)

router = APIRouter()

WRONG = "That does not match."
ROUNDS = 600_000
NO = {"$exists": False}


def _mark(proof: bytes) -> bytes:
    # The proof has already been through 600,000 slow rounds in the app. Slowing it down again here would only tire the
    # server: someone who stole the database would try passwords on the boxes instead, which are exactly as slow to open.
    return hashlib.sha256(proof).digest()


def _kept(login: Login) -> Doc:
    return {"salt": login.salt, "rounds": login.rounds, "mark": _mark(login.proof)}


def way_in(name: str, way: Way) -> Doc:
    return {f"logins.{name}": _kept(way.login), f"lock.{name}": way.box.model_dump()}


def _box_back(kept: Doc) -> BoxBack:
    return BoxBack(salt=to_text(kept["salt"]), rounds=kept["rounds"], iv=to_text(kept["iv"]), data=to_text(kept["data"]))


def account(s: Settings, user: Doc, *, with_key: bool = False) -> Account:
    """The server's key goes along only while there is no password, or after a code by email."""
    lock, box = user.get("lock"), user.get("box")
    return Account(
        email=user.get("email"),
        lock_id=user.get("lock_id"),
        lock=Lock(password=_box_back(lock["password"]), code=_box_back(lock["code"])) if lock else None,
        server=ServerBox(key=key_for(s, user), box=_box_back(box) if box else None) if with_key or not lock else None,
    )


async def knows(db: Database, email: str, user: Doc | None, way: str, proof: bytes) -> Doc:
    """Every guess at an account counts, wherever it comes from. Getting it right clears the count."""
    guesses = f"guess|{email}"
    await allow(db, guesses, 30, HOUR)
    mark = user["logins"][way]["mark"] if user else bytes(32)
    if not hmac.compare_digest(mark, _mark(proof)) or not user:
        raise HTTPException(401, WRONG)
    await forget(db, guesses, HOUR)
    return user


async def owner(db: Database, user: Doc, proof: bytes | None) -> Doc:
    """For changes that matter. With a password the cookie alone is not enough. Gives what must still be so."""
    if "logins" not in user:
        return {"logins": NO}
    if proof is None:
        raise HTTPException(401, "This needs your password.")
    await knows(db, user["email"], user, "password", proof)
    return still(user, "password")


def still(user: Doc, way: str) -> Doc:
    return {f"logins.{way}.mark": user["logins"][way]["mark"]}


async def change(db: Database, user: Doc, if_still: Doc, changes: Doc, *, gone: tuple[str, ...] = (), sign_others_out: bool = False) -> Doc:
    """Only if things are as they were when this began, so two changes at once cannot mix."""
    # Codes that were sent before belong to how things were before.
    drop = {field: "" for field in ("pending", "reset", *gone)}
    changed = await db.users.find_one_and_update(
        {"_id": user["_id"], **if_still},
        {"$unset": drop, **({"$set": changes} if changes else {}), **({"$inc": {"session": 1}} if sign_others_out else {})},
        return_document=ReturnDocument.AFTER,
    )
    if not changed:
        raise HTTPException(409, "This was changed from somewhere else just now.")
    return changed


async def from_here(request: Request, db: Database) -> None:
    await allow(db, f"login|{address(request)}", 20, 15 * MINUTE)


async def _with_password(db: Database, email: str) -> Doc | None:
    return await db.users.find_one({"email": email, "logins": {"$exists": True}})


# Beginning


@router.post("/start", status_code=201)
async def start(request: Request, response: Response, db: Db, s: Conf) -> Account:
    """A new diary, with nothing asked. Gives the app the key to shut the diary's secret away with."""
    if not s.open_signup:
        raise HTTPException(403, "New accounts are closed.")
    await allow(db, f"start|{address(request)}", 10, HOUR)
    now = datetime.now(UTC)
    # Cleared away tomorrow if the app never comes back with a box.
    user = {"session": 1, "nonce": secrets.token_hex(16), "created": now, "unfinished": now + timedelta(days=1)}
    user["_id"] = (await db.users.insert_one(user)).inserted_id
    sign_in(response, user, s)
    return account(s, user)


@router.put("/me/box")
async def first_box(new: FirstBox, user: User, db: Db, s: Conf) -> Account:
    """Only once. The secret in it is the one everything gets sealed with."""
    changes = {"lock_id": new.lock_id, "box": new.box.model_dump()}
    return account(s, await change(db, user, {"box": NO}, changes, gone=("unfinished",)))


@router.get("/me")
async def me(user: User, response: Response, s: Conf) -> Account:
    """Asked each time the app opens, which also makes the login last longer."""
    sign_in(response, user, s)
    return account(s, user)


# The password


@router.post("/me/password")
async def first_password(new: FirstPassword, user: User, response: Response, db: Db, s: Conf) -> Account:
    """Only with a confirmed address, so that a forgotten password never means a lost diary."""
    if "email" not in user:
        raise HTTPException(403, "Confirm an email address first.")
    ready = {"logins": NO, "email": user["email"], "box": {"$exists": True}}
    user = await change(db, user, ready, way_in("password", new.password) | way_in("code", new.code), sign_others_out=True)
    sign_in(response, user, s)
    return account(s, user)


@router.put("/me/password")
async def new_password(new: NewPassword, user: User, response: Response, db: Db, s: Conf) -> Account:
    if "logins" not in user:
        raise HTTPException(409, "There is no password yet.")
    user = await change(db, user, await owner(db, user, new.proof), way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    return account(s, user)


@router.put("/me/code")
async def new_code(new: NewCode, user: User, db: Db, s: Conf) -> Account:
    if "logins" not in user:
        raise HTTPException(409, "There is no password yet.")
    return account(s, await change(db, user, await owner(db, user, new.proof), way_in("code", new.code)))


@router.post("/me/password/delete")
async def no_password(sure: Sure, user: User, db: Db, s: Conf) -> Account:
    """Back to how it began: the cookie, or a code by email, is enough."""
    return account(s, await change(db, user, await owner(db, user, sure.proof), {}, gone=("logins", "lock")))


# Logging in


async def _salt(ask: Address, way: str, request: Request, db: Database, s: Settings) -> Salted:
    await allow(db, f"salt|{address(request)}", 60, 15 * MINUTE)
    user = await _with_password(db, ask.email)
    if user:
        return Salted(salt=to_text(user["logins"][way]["salt"]), rounds=user["logins"][way]["rounds"])
    # A made-up answer, always the same for the same address, so this does not tell who has an account.
    secret = s.jwt_secret.get_secret_value().encode()
    return Salted(salt=to_text(hmac.digest(secret, f"salt|{way}|{ask.email}".encode(), "sha256")[:16]), rounds=ROUNDS)


@router.post("/login/salt")
async def login_salt(ask: Address, request: Request, db: Db, s: Conf) -> Salted:
    """The app needs this to turn the password into a proof."""
    return await _salt(ask, "password", request, db, s)


@router.post("/login")
async def login(who: SignIn, request: Request, response: Response, db: Db, s: Conf) -> Account:
    await from_here(request, db)
    user = await knows(db, who.email, await _with_password(db, who.email), "password", who.proof)
    sign_in(response, user, s)
    return account(s, user)


@router.post("/logout", status_code=204)
async def logout(response: Response, s: Conf) -> None:
    sign_out(response, s)


@router.post("/logout/everywhere", status_code=204)
async def logout_everywhere(user: User, response: Response, db: Db, s: Conf) -> None:
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"session": 1}})
    sign_out(response, s)


# The code on paper, for when the email address is lost as well


@router.post("/recover/salt")
async def recover_salt(ask: Address, request: Request, db: Db, s: Conf) -> Salted:
    return await _salt(ask, "code", request, db, s)


@router.post("/recover/open")
async def recover_open(who: SignIn, request: Request, db: Db, s: Conf) -> Account:
    """First half: the recovery code gets the box it opens."""
    await from_here(request, db)
    return account(s, await knows(db, who.email, await _with_password(db, who.email), "code", who.proof))


@router.post("/recover")
async def recover(new: Recover, request: Request, response: Response, db: Db, s: Conf) -> Account:
    """Second half: the app has opened that box, and shut the same secret away behind a new password."""
    await from_here(request, db)
    user = await knows(db, new.email, await _with_password(db, new.email), "code", new.proof)
    user = await change(db, user, still(user, "code"), way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    return account(s, user)


# The end


@router.post("/me/delete", status_code=204)
async def delete_account(sure: Sure, user: User, response: Response, db: Db, s: Conf) -> None:
    """The account and everything in it, for good."""
    await owner(db, user, sure.proof)
    await db.users.delete_one({"_id": user["_id"]})
    await db.things.delete_many({"user": user["_id"]})
    sign_out(response, s)
