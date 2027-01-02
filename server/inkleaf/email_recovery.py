"""
A third way into a diary, for those who ask for it: a code sent by email.

The diary's secret lies in a box of its own. The key to that box is made from RECOVERY_KEY, which is in the server's
settings and not in MongoDB, so a stolen database opens nothing. But whoever runs the server has both. That is the
price of this way in, and why it is off until someone turns it on.
"""

import base64
import hmac
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pymongo import ReturnDocument

from .accounts import account, box_back, change, from_here, knows, way_in
from .db import Database, Db, Doc
from .limits import HOUR, address, allow
from .mail import NotSent, needs_mail, send
from .session import Conf, User, sign_in
from .settings import Settings
from .shapes import Account, AskSalt, ConfirmEmail, EmailCode, FinishRecovery, NewEmail, Opened, RecoveryKey, Sure

router = APIRouter()

LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
GOOD_FOR = timedelta(minutes=15)
MOST_TRIES = 10
REFUSED = "That code does not match, or is too old."


def _made_from(s: Settings, *what: object) -> bytes:
    return hmac.digest(s.recovery_key.get_secret_value().encode(), "|".join(map(str, what)).encode(), "sha256")


def _key(s: Settings, user: Doc, nonce: str) -> str:
    """Opens the box. Different for every account, and each time an address is set."""
    return base64.b64encode(_made_from(s, "box", user["_id"], nonce)).decode()


def _new_code(s: Settings, user: Doc) -> tuple[str, Doc]:
    code = "".join(secrets.choice(LETTERS) for _ in range(8))
    kept = {"mark": _made_from(s, "code", user["_id"], code), "until": datetime.now(UTC) + GOOD_FOR, "tries": 0}
    return f"{code[:4]}-{code[4:]}", kept


async def _claim(db: Database, s: Settings, who: Doc, field: str, code: str) -> Doc:
    """Counts the try before looking at the code, so trying many at once does not help."""
    user = await db.users.find_one_and_update(
        who | {f"{field}.until": {"$gt": datetime.now(UTC)}, f"{field}.tries": {"$lt": MOST_TRIES}},
        {"$inc": {f"{field}.tries": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not user or not hmac.compare_digest(user[field]["mark"], _made_from(s, "code", user["_id"], code)):
        raise HTTPException(401, REFUSED)
    return user


@router.post("/me/email")
async def set_email(new: NewEmail, request: Request, user: User, db: Db, s: Conf) -> RecoveryKey:
    """First half: sends a code to the address, and gives the app the key for the new box."""
    needs_mail(s)
    await knows(db, user["username"], user, "password", new.proof)
    await allow(db, f"mail|{address(request)}", 10, HOUR)
    await allow(db, f"mail|to|{new.email.lower()}", 5, HOUR)
    code, kept = _new_code(s, user)
    nonce = secrets.token_hex(16)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"pending": kept | {"address": new.email, "nonce": nonce}}})
    text = (
        f"Your code is {code}\n\nType it in Ink-Leaf within 15 minutes to use this address for getting back into your diary."
        "\n\nIf you did not ask for this, you can ignore it.\n"
    )
    try:
        await run_in_threadpool(send, s, new.email, "Confirm your address for Ink-Leaf", text)
    except NotSent:
        raise HTTPException(502, "The email could not be sent.") from None
    return RecoveryKey(key=_key(s, user, nonce))


@router.post("/me/email/confirm")
async def confirm_email(new: ConfirmEmail, user: User, db: Db, s: Conf) -> Account:
    """Second half: the address is real, and here is the box. Until now nothing has changed."""
    user = await _claim(db, s, {"_id": user["_id"]}, "pending", new.code)
    pending = user["pending"]
    email = {"address": pending["address"], "nonce": pending["nonce"], "box": new.box.model_dump()}
    return account(await change(db, user, {"pending.mark": pending["mark"]}, {"email": email}))


@router.post("/me/email/delete")
async def remove_email(sure: Sure, user: User, db: Db) -> Account:
    """Takes the box away as well. From then on the server cannot help any more."""
    await knows(db, user["username"], user, "password", sure.proof)
    return account(await change(db, user, {}, {}, gone=["email"]))


async def _write_to(db: Database, s: Settings, username: str) -> None:
    user = await db.users.find_one({"username": username, "email": {"$exists": True}})
    if not user:
        return
    code, kept = _new_code(s, user)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"reset": kept}})
    text = (
        f"Your code is {code}\n\nType it in Ink-Leaf within 15 minutes to choose a new password for {username}."
        "\n\nNever give this code to anyone: it opens your diary. If you did not ask for it, you can ignore it.\n"
    )
    try:
        await run_in_threadpool(send, s, user["email"]["address"], "Your code for Ink-Leaf", text)
    except NotSent:
        pass  # Already written down. Saying so here would tell a stranger that there is such an account.


@router.post("/recover/email", status_code=202)
async def ask_for_code(ask: AskSalt, request: Request, later: BackgroundTasks, db: Db, s: Conf) -> None:
    """Always the same answer, and just as fast, whether or not there is such an account or address."""
    needs_mail(s)
    await allow(db, f"mail|{address(request)}", 10, HOUR)
    await allow(db, f"mail|for|{ask.username}", 5, HOUR)
    later.add_task(_write_to, db, s, ask.username)


@router.post("/recover/email/open")
async def open_with_email(who: EmailCode, request: Request, db: Db, s: Conf) -> Opened:
    """The code is right: here is the box and its key. The app opens it and asks for a new password."""
    needs_mail(s)
    await from_here(request, db)
    user = await _claim(db, s, {"username": who.username, "email": {"$exists": True}}, "reset", who.code)
    email = user["email"]
    return Opened(lock_id=user["lock"]["id"], box=box_back(email["box"]), key=_key(s, user, email["nonce"]))


@router.post("/recover/email/finish")
async def finish_with_email(new: FinishRecovery, request: Request, response: Response, later: BackgroundTasks, db: Db, s: Conf) -> Account:
    """The same secret, now behind the new password. The code is used up, and every other device is logged out."""
    needs_mail(s)
    await from_here(request, db)
    user = await _claim(db, s, {"username": new.username, "email": {"$exists": True}}, "reset", new.code)
    user = await change(db, user, {"reset.mark": user["reset"]["mark"]}, way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    later.add_task(_tell, s, user["email"]["address"], user["username"])
    return account(user)


def _tell(s: Settings, to: str, username: str) -> None:
    text = (
        f"The password of {username} was just changed with a code sent to this address, and every other device was logged out."
        "\n\nIf this was not you, someone can read your email. Secure your email first, then do the same again yourself.\n"
    )
    try:
        send(s, to, "Your Ink-Leaf password was changed", text)
    except NotSent:
        pass
