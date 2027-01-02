import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from . import accounts, email_recovery, things
from .db import Db, connect, pick, prepare
from .guard import Guard
from .settings import settings

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def life(app: FastAPI) -> AsyncIterator[None]:
    s = settings()
    async with connect(s) as client:
        app.state.db = pick(client, s)
        await prepare(app.state.db)
        yield


async def no_database(_: Request, problem: Exception) -> JSONResponse:
    log.error("MongoDB: %s", type(problem).__name__)
    return JSONResponse({"detail": "The server cannot reach its storage. Try again soon."}, 503)


async def not_right(_: Request, problem: Exception) -> JSONResponse:
    # The usual answer repeats what was sent, and a proof should never be repeated.
    assert isinstance(problem, RequestValidationError)
    return JSONResponse({"detail": [{"loc": e["loc"], "msg": e["msg"]} for e in problem.errors()]}, 422)


def build() -> FastAPI:
    s = settings()
    app = FastAPI(
        title="Ink-Leaf",
        lifespan=life,
        docs_url="/api/docs" if s.local else None,
        openapi_url="/api/openapi.json" if s.local else None,
        redoc_url=None,
    )
    app.add_exception_handler(PyMongoError, no_database)
    app.add_exception_handler(RequestValidationError, not_right)
    app.add_middleware(Guard, origins=s.origin_list)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "If-Match", "If-None-Match", "X-Kind", "X-About"],
        expose_headers=["ETag", "X-Kind", "X-About", "Retry-After"],
        max_age=3600,
    )
    app.include_router(accounts.router, prefix="/api")
    app.include_router(email_recovery.router, prefix="/api")
    app.include_router(things.router, prefix="/api")

    @app.get("/api/health")
    async def health(db: Db) -> dict[str, bool]:
        await db.command("ping")
        return {"ok": True}

    return app
