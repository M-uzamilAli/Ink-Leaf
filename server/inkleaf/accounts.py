"""Accounts. The password and the recovery code never come here, only proof that someone knows them."""

import hashlib
import hmac
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .db import Database, Db, Doc
from .limits import HOUR, MINUTE, address, allow, forget
from .session import Conf, User, sign_in, sign_out
from .settings import Settings
from .shapes import Account, AskSalt, BoxBack, Lock, Login, NewCode, NewPassword, Recover, Register, Salted, SignIn, Sure, Way, to_text

router = APIRouter()

WRONG = "That does not match."
ROUNDS = 600_000


def _mark(proof: bytes) -> bytes:
    # The proof has already been through 600,000 slow rounds in the app. Slowing it down again here would only tire the
    # server: someone who stole the database would try passwords on the boxes instead, which are exactly as slow to open.
    return hashlib.sha256(proof).digest()


def _kept(login: Login) -> Doc:
    return {"salt": login.salt, "rounds": login.rounds, "mark": _mark(login.proof)}


def way_in(name: str, way: Way) -> Doc:
    return {f"logins.{name}": _kept(way.login), f"lock.{name}": way.box.model_dump()}


def box_back(kept: Doc) -> BoxBack:
    return BoxBack(salt=to_text(kept["salt"]), rounds=kept["rounds"], iv=to_text(kept["iv"]), data=to_text(kept["data"]))


def account(user: Doc) -> Account:
    lock = user["lock"]
    email = user.get("email", {}).get("address")
    return Account(username=user["username"], email=email, lock=Lock(id=lock["id"], password=box_back(lock["password"]), code=box_back(lock["code"])))


async def knows(db: Database, username: str, user: Doc | None, way: str, proof: bytes) -> Doc:
    """Every guess at an account counts, wherever it comes from. Getting it right clears the count."""
    guesses = f"guess|{username}"
    await allow(db, guesses, 30, HOUR)
    mark = user["logins"][way]["mark"] if user else bytes(32)
    if not hmac.compare_digest(mark, _mark(proof)) or not user:
        raise HTTPException(401, WRONG)
    await forget(db, guesses, HOUR)
    return user


async def change(db: Database, user: Doc, still: Doc, changes: Doc, *, gone: list[str] | None = None, sign_others_out: bool = False) -> Doc:
    """Only if the way in that was just shown is `still` the current one, so two changes at once cannot mix."""
    # Codes that were sent before belong to how things were before.
    drop = {field: "" for field in ["pending", "reset", *(gone or [])]}
    changed = await db.users.find_one_and_update(
        {"_id": user["_id"], **still},
        {"$unset": drop, **({"$set": changes} if changes else {}), **({"$inc": {"session": 1}} if sign_others_out else {})},
        return_document=ReturnDocument.AFTER,
    )
    if not changed:
        raise HTTPException(409, "This was changed from somewhere else just now.")
    return changed


def _still(user: Doc, way: str) -> Doc:
    return {f"logins.{way}.mark": user["logins"][way]["mark"]}


async def from_here(request: Request, db: Database) -> None:
    await allow(db, f"login|{address(request)}", 20, 15 * MINUTE)


@router.post("/register", status_code=201)
async def register(new: Register, request: Request, response: Response, db: Db, s: Conf) -> Account:
    if not s.open_signup:
        raise HTTPException(403, "New accounts are closed.")
    await allow(db, f"register|{address(request)}", 10, HOUR)
    user = {
        "username": new.username,
        "session": 1,
        "logins": {"password": _kept(new.password.login), "code": _kept(new.code.login)},
        "lock": {"id": new.lock_id, "password": new.password.box.model_dump(), "code": new.code.box.model_dump()},
        "created": datetime.now(UTC),
    }
    try:
        user["_id"] = (await db.users.insert_one(user)).inserted_id
    except DuplicateKeyError:
        raise HTTPException(409, "That name is taken.") from None
    sign_in(response, user, s)
    return account(user)


async def _salt(ask: AskSalt, way: str, request: Request, db: Database, s: Settings) -> Salted:
    await allow(db, f"salt|{address(request)}", 60, 15 * MINUTE)
    user = await db.users.find_one({"username": ask.username}, {f"logins.{way}": 1})
    if user:
        return Salted(salt=to_text(user["logins"][way]["salt"]), rounds=user["logins"][way]["rounds"])
    # A made-up answer, always the same for the same name, so this does not tell who has an account.
    secret = s.jwt_secret.get_secret_value().encode()
    made_up = hmac.digest(secret, f"salt|{way}|{ask.username}".encode(), "sha256")[:16]
    return Salted(salt=to_text(made_up), rounds=ROUNDS)


@router.post("/login/salt")
async def login_salt(ask: AskSalt, request: Request, db: Db, s: Conf) -> Salted:
    """The app needs this to turn the password into a proof."""
    return await _salt(ask, "password", request, db, s)


@router.post("/login")
async def login(who: SignIn, request: Request, response: Response, db: Db, s: Conf) -> Account:
    await from_here(request, db)
    user = await knows(db, who.username, await db.users.find_one({"username": who.username}), "password", who.proof)
    sign_in(response, user, s)
    return account(user)


@router.post("/recover/salt")
async def recover_salt(ask: AskSalt, request: Request, db: Db, s: Conf) -> Salted:
    return await _salt(ask, "code", request, db, s)


@router.post("/recover/open")
async def recover_open(who: SignIn, request: Request, db: Db) -> Account:
    """Forgotten password, first half: the recovery code gets the box it opens."""
    await from_here(request, db)
    user = await knows(db, who.username, await db.users.find_one({"username": who.username}), "code", who.proof)
    return account(user)


@router.post("/recover")
async def recover(new: Recover, request: Request, response: Response, db: Db, s: Conf) -> Account:
    """Second half: the app has opened that box, and shut the same secret away behind a new password."""
    await from_here(request, db)
    user = await knows(db, new.username, await db.users.find_one({"username": new.username}), "code", new.proof)
    user = await change(db, user, _still(user, "code"), way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    return account(user)


@router.post("/logout", status_code=204)
async def logout(response: Response, s: Conf) -> None:
    sign_out(response, s)


@router.post("/logout/everywhere", status_code=204)
async def logout_everywhere(user: User, response: Response, db: Db, s: Conf) -> None:
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"session": 1}})
    sign_out(response, s)


@router.get("/me")
async def me(user: User, response: Response, s: Conf) -> Account:
    """Asked each time the app opens, which also makes the login last longer."""
    sign_in(response, user, s)
    return account(user)


@router.put("/me/password")
async def new_password(new: NewPassword, user: User, response: Response, db: Db, s: Conf) -> Account:
    await knows(db, user["username"], user, "password", new.proof)
    user = await change(db, user, _still(user, "password"), way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    return account(user)


@router.put("/me/code")
async def new_code(new: NewCode, user: User, db: Db) -> Account:
    await knows(db, user["username"], user, "password", new.proof)
    return account(await change(db, user, _still(user, "password"), way_in("code", new.code)))


@router.post("/me/delete", status_code=204)
async def delete_account(sure: Sure, user: User, response: Response, db: Db, s: Conf) -> None:
    """The account and everything in it, for good."""
    await knows(db, user["username"], user, "password", sure.proof)
    await db.users.delete_one({"_id": user["_id"]})
    await db.things.delete_many({"user": user["_id"]})
    sign_out(response, s)
