"""Codes by email: to confirm an address, to get in without a password, and to replace a forgotten one."""

import hmac
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .accounts import NO, account, change, from_here, owner, way_in
from .db import Database, Db, Doc
from .limits import HOUR, address, allow
from .mail import NotSent, needs_mail, send
from .server_key import made_from
from .session import Conf, User, sign_in
from .settings import Settings
from .shapes import Account, Address, ConfirmEmail, EmailCode, FinishRecovery, NewEmail

router = APIRouter()

LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
GOOD_FOR = timedelta(minutes=15)
MOST_TRIES = 10
REFUSED = "That code does not match, or is too old."


def _new_code(s: Settings, user: Doc) -> tuple[str, Doc]:
    code = "".join(secrets.choice(LETTERS) for _ in range(8))
    kept = {"mark": made_from(s, "code", user["_id"], code), "until": datetime.now(UTC) + GOOD_FOR, "tries": 0}
    return f"{code[:4]}-{code[4:]}", kept


async def _claim(db: Database, s: Settings, who: Doc, field: str, code: str) -> Doc:
    """Counts the try before looking at the code, so trying many at once does not help."""
    user = await db.users.find_one_and_update(
        who | {f"{field}.until": {"$gt": datetime.now(UTC)}, f"{field}.tries": {"$lt": MOST_TRIES}},
        {"$inc": {f"{field}.tries": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not user or not hmac.compare_digest(user[field]["mark"], made_from(s, "code", user["_id"], code)):
        raise HTTPException(401, REFUSED)
    return user


@router.post("/me/email", status_code=202)
async def set_email(new: NewEmail, request: Request, user: User, db: Db, s: Conf) -> None:
    """A first address, or another one. Nothing changes until the code comes back."""
    needs_mail(s)
    await owner(db, user, new.proof)
    await allow(db, f"mail|{address(request)}", 10, HOUR)
    await allow(db, f"mail|to|{new.email}", 5, HOUR)
    code, kept = _new_code(s, user)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"pending": kept | {"email": new.email}}})
    text = (
        f"Your code is {code}\n\nType it in Ink-Leaf within 15 minutes to use this address for your diary."
        "\n\nIf you did not ask for this, you can ignore it.\n"
    )
    try:
        await run_in_threadpool(send, s, new.email, "Confirm your address for Ink-Leaf", text)
    except NotSent:
        raise HTTPException(502, "The email could not be sent.") from None


@router.post("/me/email/confirm")
async def confirm_email(new: ConfirmEmail, user: User, db: Db, s: Conf) -> Account:
    user = await _claim(db, s, {"_id": user["_id"]}, "pending", new.code)
    pending = user["pending"]
    try:
        return account(s, await change(db, user, {"pending.mark": pending["mark"]}, {"email": pending["email"]}))
    except DuplicateKeyError:
        # Whoever hears this has just shown that the address is theirs.
        raise HTTPException(409, "There is already a diary with this address. Log in to it instead.") from None


async def _write_to(db: Database, s: Settings, email: str) -> None:
    user = await db.users.find_one({"email": email})
    if not user:
        return
    code, kept = _new_code(s, user)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"reset": kept}})
    text = (
        f"Your code is {code}\n\nType it in Ink-Leaf within 15 minutes to open your diary."
        "\n\nNever give this code to anyone. If you did not ask for it, you can ignore it.\n"
    )
    try:
        await run_in_threadpool(send, s, email, "Your code for Ink-Leaf", text)
    except NotSent:
        pass  # Already written down. Saying so here would tell a stranger that there is such an account.


@router.post("/email", status_code=202)
async def ask_for_code(ask: Address, request: Request, later: BackgroundTasks, db: Db, s: Conf) -> None:
    """Always the same answer, and just as fast, whether or not anyone has this address."""
    needs_mail(s)
    await allow(db, f"mail|{address(request)}", 10, HOUR)
    await allow(db, f"mail|for|{ask.email}", 5, HOUR)
    later.add_task(_write_to, db, s, ask.email)


@router.post("/email/open")
async def open_with_code(who: EmailCode, request: Request, response: Response, db: Db, s: Conf) -> Account:
    """Without a password this is all it takes. With one, the app gets the server's box, and must choose a new password."""
    needs_mail(s)
    await from_here(request, db)
    user = await _claim(db, s, {"email": who.email}, "reset", who.code)
    if "logins" not in user:
        user = await change(db, user, {"reset.mark": user["reset"]["mark"], "logins": NO}, {})
        sign_in(response, user, s)
    return account(s, user, with_key=True)


@router.post("/email/finish")
async def finish_with_code(new: FinishRecovery, request: Request, response: Response, later: BackgroundTasks, db: Db, s: Conf) -> Account:
    """The same secret, now behind the new password. The code is used up, and every other device is logged out."""
    needs_mail(s)
    await from_here(request, db)
    user = await _claim(db, s, {"email": new.email, "logins": {"$exists": True}}, "reset", new.code)
    user = await change(db, user, {"reset.mark": user["reset"]["mark"]}, way_in("password", new.password), sign_others_out=True)
    sign_in(response, user, s)
    later.add_task(_tell, s, user["email"])
    return account(s, user)


def _tell(s: Settings, to: str) -> None:
    text = (
        "The password of your diary was just changed with a code sent to this address, and every other device was logged out."
        "\n\nIf this was not you, someone can read your email. Secure your email first, then do the same again yourself.\n"
    )
    try:
        send(s, to, "Your Ink-Leaf password was changed", text)
    except NotSent:
        pass
