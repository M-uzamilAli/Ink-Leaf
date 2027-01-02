"""One kind of code, by email. It shows that an address is yours, and that is all it takes to begin a diary or to open it."""

import hmac
import secrets
import time
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pymongo.errors import DuplicateKeyError

from .accounts import account, change, from_here, owner
from .db import Database, Db, Doc
from .limits import HOUR, address, allow
from .mail import NotSent, needs_mail, send
from .server_key import made_from
from .session import BY_CODE, Conf, User, sign_in
from .settings import Settings
from .shapes import Account, Address, EmailCode, NewEmail

router = APIRouter()

LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
GOOD_FOR = timedelta(minutes=15)
MOST_TRIES = 10


async def _send_code(db: Database, s: Settings, email: str) -> None:
    """A new code takes the place of the one before."""
    code = "".join(secrets.choice(LETTERS) for _ in range(8))
    kept = {"mark": made_from(s, "code", email, code), "until": datetime.now(UTC) + GOOD_FOR, "tries": 0}
    await db.codes.replace_one({"_id": email}, kept, upsert=True)
    text = (
        f"Your code is {code[:4]}-{code[4:]}\n\nType it in Ink-Leaf within 15 minutes to open your diary."
        "\n\nNever give this code to anyone. If you did not ask for it, you can ignore it.\n"
    )
    await run_in_threadpool(send, s, email, "Your code for Ink-Leaf", text)


async def _send_if_known(db: Database, s: Settings, email: str) -> None:
    if await db.users.find_one({"email": email}, {"_id": 1}):
        try:
            await _send_code(db, s, email)
        except NotSent:
            pass  # Already written down. Saying so would tell a stranger that there is such an account.


async def _use(db: Database, s: Settings, who: EmailCode) -> None:
    """Counts the try before looking at the code, so trying many at once does not help. A right one works once."""
    kept = await db.codes.find_one_and_update(
        {"_id": who.email, "until": {"$gt": datetime.now(UTC)}, "tries": {"$lt": MOST_TRIES}}, {"$inc": {"tries": 1}}
    )
    right = kept and hmac.compare_digest(kept["mark"], made_from(s, "code", who.email, who.code))
    if not right or not (await db.codes.delete_one({"_id": who.email, "mark": kept["mark"]})).deleted_count:
        raise HTTPException(401, "That code does not match, or is too old.")


@router.post("/email", status_code=202)
async def ask_for_code(ask: Address, request: Request, later: BackgroundTasks, db: Db, s: Conf) -> None:
    """The same answer and the same letter, whether or not anyone has this address."""
    needs_mail(s)
    await allow(db, f"mail|{address(request)}", 10, HOUR)
    await allow(db, f"mail|to|{ask.email}", 5, HOUR)
    if not s.open_signup:
        later.add_task(_send_if_known, db, s, ask.email)
        return
    try:
        await _send_code(db, s, ask.email)
    except NotSent:
        raise HTTPException(502, "The email could not be sent.") from None


async def _whose(db: Database, s: Settings, email: str) -> Doc:
    user = await db.users.find_one({"email": email})
    if user:
        return user
    if not s.open_signup:
        raise HTTPException(403, "New accounts are closed.")
    user = {"email": email, "session": 1, "nonce": secrets.token_hex(16), "created": datetime.now(UTC)}
    user["_id"] = (await db.users.insert_one(user)).inserted_id
    return user


@router.post("/email/open")
async def open_with_code(who: EmailCode, request: Request, response: Response, db: Db, s: Conf) -> Account:
    """Begins an account if this address has none. The app gets the server's box, and can set a password from there."""
    needs_mail(s)
    await from_here(request, db)
    await _use(db, s, who)
    user = await _whose(db, s, who.email)
    sign_in(response, user, s, code_until=time.time() + BY_CODE)
    return account(s, user, with_key=True)


@router.put("/me/email")
async def another_email(new: NewEmail, user: User, db: Db, s: Conf) -> Account:
    """The code shows that the new address is theirs, and the password that the diary is."""
    still = await owner(db, user, new.proof)
    await _use(db, s, new)
    try:
        return account(s, await change(db, user, still, {"email": new.email}))
    except DuplicateKeyError:
        raise HTTPException(409, "There is already a diary with this address.") from None
