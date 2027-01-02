"""Slows down anyone who asks too often. The counting is done in MongoDB, so a restart does not forget it."""

import ipaddress
import time
from datetime import UTC, datetime

from fastapi import HTTPException, Request
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .db import Database

MINUTE = 60
HOUR = 60 * MINUTE


def address(request: Request) -> str:
    """One home often has a whole range of IPv6 addresses, so the range counts as one."""
    host = request.client.host if request.client else "unknown"
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return host
    return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)


def _name(key: str, seconds: int) -> str:
    return f"{key}|{seconds}|{int(time.time()) // seconds}"


async def allow(db: Database, key: str, most: int, seconds: int) -> None:
    """Counts first and checks after, so many requests at the same moment cannot slip through together."""
    ends = (int(time.time()) // seconds + 1) * seconds
    for last in (False, True):
        try:
            found = await db.tries.find_one_and_update(
                {"_id": _name(key, seconds)},
                {"$inc": {"n": 1}, "$setOnInsert": {"until": datetime.fromtimestamp(ends, UTC)}},
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
            break
        except DuplicateKeyError:  # Two first requests at once. The second time round it is there.
            if last:
                raise
    if found["n"] > most:
        wait = max(1, ends - int(time.time()))
        raise HTTPException(429, "Too many tries. Wait a little.", headers={"Retry-After": str(wait)})


async def forget(db: Database, key: str, seconds: int) -> None:
    await db.tries.delete_one({"_id": _name(key, seconds)})
