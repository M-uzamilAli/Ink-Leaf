"""Codes by email: to confirm an address, and to get in without the password."""

import hmac
import secrets
import time
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .accounts import account, change, from_here, owner
from .db import Database, Db, Doc
from .limits import HOUR, address, allow
from .mail import NotSent, needs_mail, send
from .server_key import made_from
from .session import BY_CODE, Conf, User, sign_in
from .settings import Settings
from .shapes import Account, Address, ConfirmEmail, EmailCode, NewEmail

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
    """The code is all it takes, with or without a password. The app gets the server's box, and can then set a new password."""
    needs_mail(s)
    await from_here(request, db)
    user = await _claim(db, s, {"email": who.email}, "reset", who.code)
    user = await change(db, user, {"reset.mark": user["reset"]["mark"]}, {})
    sign_in(response, user, s, code_until=time.time() + BY_CODE)
    return account(s, user, with_key=True)
