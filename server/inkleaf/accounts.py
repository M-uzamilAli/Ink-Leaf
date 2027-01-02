"""
Accounts. One begins when someone types the code that was sent to their address, and can have a password from then on.

The password never comes here, only proof that someone knows it.
"""

import hashlib
import hmac

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pymongo import ReturnDocument

from .db import Database, Db, Doc
from .limits import HOUR, MINUTE, address, allow, forget
from .mail import tell_changed
from .server_key import key_for
from .session import Conf, User, sign_in, sign_out
from .settings import Settings
from .shapes import Account, Address, BoxBack, FirstBox, Salted, ServerBox, SetPassword, SignIn, Sure, Way, to_text

router = APIRouter()

WRONG = "That does not match."
ROUNDS = 600_000
NO = {"$exists": False}


def _mark(proof: bytes) -> bytes:
    # The proof has already been through 600,000 slow rounds in the app. Slowing it down again here would only tire the
    # server: someone who stole the database would try passwords on the boxes instead, which are exactly as slow to open.
    return hashlib.sha256(proof).digest()


def _way_in(way: Way) -> Doc:
    return {"login": {"salt": way.login.salt, "rounds": way.login.rounds, "mark": _mark(way.login.proof)}, "lock": way.box.model_dump()}


def _box_back(kept: Doc) -> BoxBack:
    return BoxBack(salt=to_text(kept["salt"]), rounds=kept["rounds"], iv=to_text(kept["iv"]), data=to_text(kept["data"]))


def account(s: Settings, user: Doc, *, with_key: bool = False) -> Account:
    """The server's key goes along only while there is no password, or after a code by email."""
    lock, box = user.get("lock"), user.get("box")
    return Account(
        email=user["email"],
        lock_id=user.get("lock_id"),
        password=_box_back(lock) if lock else None,
        server=ServerBox(key=key_for(s, user), box=_box_back(box) if box else None) if with_key or not lock else None,
    )


async def knows(db: Database, email: str, user: Doc | None, proof: bytes) -> Doc:
    """Every guess at an account counts, wherever it comes from. Getting it right clears the count."""
    guesses = f"guess|{email}"
    await allow(db, guesses, 30, HOUR)
    mark = user["login"]["mark"] if user else bytes(32)
    if not hmac.compare_digest(mark, _mark(proof)) or not user:
        raise HTTPException(401, WRONG)
    await forget(db, guesses, HOUR)
    return user


async def owner(db: Database, user: Doc, proof: bytes | None) -> Doc:
    """For changes that matter. With a password the cookie alone is not enough, unless it was just given for a code by
    email: someone who forgot the password cannot be asked for it. Gives what must still be so."""
    if "login" not in user:
        return {"login": NO}
    if proof is not None:
        await knows(db, user["email"], user, proof)
    elif not user["code_until"]:
        raise HTTPException(401, "This needs your password.")
    return {"login.mark": user["login"]["mark"]}


async def change(db: Database, user: Doc, if_still: Doc, changes: Doc, *, gone: tuple[str, ...] = (), sign_others_out: bool = False) -> Doc:
    """Only if things are as they were when this began, so two changes at once cannot mix."""
    steps = {"$set": changes, "$unset": {field: "" for field in gone}, "$inc": {"session": 1} if sign_others_out else {}}
    changed = await db.users.find_one_and_update(
        {"_id": user["_id"], **if_still}, {step: what for step, what in steps.items() if what}, return_document=ReturnDocument.AFTER
    )
    if not changed:
        raise HTTPException(409, "This was changed from somewhere else just now.")
    # A code that was sent before belongs to how things were before.
    await db.codes.delete_one({"_id": user["email"]})
    return changed


async def from_here(request: Request, db: Database) -> None:
    await allow(db, f"login|{address(request)}", 20, 15 * MINUTE)


async def _with_password(db: Database, email: str) -> Doc | None:
    return await db.users.find_one({"email": email, "login": {"$exists": True}})


# Beginning


@router.put("/me/box")
async def first_box(new: FirstBox, user: User, db: Db, s: Conf) -> Account:
    """Only once. The secret in it is the one everything gets sealed with."""
    return account(s, await change(db, user, {"box": NO}, {"lock_id": new.lock_id, "box": new.box.model_dump()}))


@router.get("/me")
async def me(user: User, response: Response, s: Conf) -> Account:
    """Asked each time the app opens, which also makes the login last longer."""
    sign_in(response, user, s, code_until=user["code_until"])
    return account(s, user)


# The password


@router.put("/me/password")
async def set_password(new: SetPassword, user: User, response: Response, later: BackgroundTasks, db: Db, s: Conf) -> Account:
    """The first one, or another."""
    ready = {**await owner(db, user, new.proof), "box": {"$exists": True}}
    changed = await change(db, user, ready, _way_in(new.password), sign_others_out=True)
    sign_in(response, changed, s)
    if "login" in user and new.proof is None:
        later.add_task(tell_changed, s, user["email"])
    return account(s, changed)


@router.post("/me/password/delete")
async def no_password(sure: Sure, user: User, db: Db, s: Conf) -> Account:
    """Back to how it began: a code by email is enough."""
    return account(s, await change(db, user, await owner(db, user, sure.proof), {}, gone=("login", "lock")))


# Logging in


@router.post("/login/salt")
async def login_salt(ask: Address, request: Request, db: Db, s: Conf) -> Salted:
    """The app needs this to turn the password into a proof."""
    await allow(db, f"salt|{address(request)}", 60, 15 * MINUTE)
    user = await _with_password(db, ask.email)
    if user:
        return Salted(salt=to_text(user["login"]["salt"]), rounds=user["login"]["rounds"])
    # A made-up answer, always the same for the same address, so this does not tell who has an account.
    secret = s.jwt_secret.get_secret_value().encode()
    return Salted(salt=to_text(hmac.digest(secret, f"salt|{ask.email}".encode(), "sha256")[:16]), rounds=ROUNDS)


@router.post("/login")
async def login(who: SignIn, request: Request, response: Response, db: Db, s: Conf) -> Account:
    await from_here(request, db)
    user = await knows(db, who.email, await _with_password(db, who.email), who.proof)
    sign_in(response, user, s)
    return account(s, user)


@router.post("/logout", status_code=204)
async def logout(response: Response, s: Conf) -> None:
    sign_out(response, s)


@router.post("/logout/everywhere", status_code=204)
async def logout_everywhere(user: User, response: Response, db: Db, s: Conf) -> None:
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"session": 1}})
    sign_out(response, s)


# The end


@router.post("/me/delete", status_code=204)
async def delete_account(sure: Sure, user: User, response: Response, db: Db, s: Conf) -> None:
    """The account and everything in it, for good."""
    await owner(db, user, sure.proof)
    await db.users.delete_one({"_id": user["_id"]})
    await db.things.delete_many({"user": user["_id"]})
    sign_out(response, s)
