from datetime import UTC
from typing import Annotated, Any

from bson.codec_options import CodecOptions
from fastapi import Depends, Request
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from .settings import Settings

type Doc = dict[str, Any]
type Database = AsyncDatabase[Doc]


def connect(s: Settings) -> AsyncMongoClient[Doc]:
    return AsyncMongoClient(s.mongo_url.get_secret_value(), serverSelectionTimeoutMS=5000)


def pick(client: AsyncMongoClient[Doc], s: Settings) -> Database:
    return client.get_database(s.mongo_db, codec_options=CodecOptions(tz_aware=True, tzinfo=UTC))


async def prepare(db: Database) -> None:
    await db.users.create_index("email", unique=True, partialFilterExpression={"email": {"$exists": True}})
    # Those that never got a box hold nothing, and are cleared away.
    await db.users.create_index("unfinished", expireAfterSeconds=0)
    # Holds everything the list shows, so listing never has to read the photos and recordings themselves.
    await db.things.create_index([("user", 1), ("id", 1), ("kind", 1), ("rev", 1), ("size", 1), ("about", 1)], name="list")
    # MongoDB clears old counters away by itself.
    await db.tries.create_index("until", expireAfterSeconds=0)


def _db(request: Request) -> Database:
    return request.app.state.db


Db = Annotated[Database, Depends(_db)]
