"""Stands at the door: turns away what is too large, or was sent by another website."""

from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .things import MAX_BODY

SMALL = 16 * 1024
TOO_LARGE = "That is too large."


class Guard:
    def __init__(self, app: ASGIApp, origins: list[str]) -> None:
        self.app = app
        self.origins = set(origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        most = MAX_BODY if scope["path"].startswith("/api/things/") else SMALL
        size = headers.get("content-length", "0")
        origin = headers.get("origin")

        async def answer(message: Message) -> None:
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                out["Cache-Control"] = "no-store"
                out["X-Content-Type-Options"] = "nosniff"
            await send(message)

        if origin and scope["method"] not in ("GET", "HEAD", "OPTIONS") and origin not in self.origins:
            return await JSONResponse({"detail": "Not from there."}, 403)(scope, receive, answer)
        if not size.isdecimal() or int(size) > most:
            return await JSONResponse({"detail": TOO_LARGE}, 413)(scope, receive, answer)

        got = 0

        async def counted() -> Message:
            # The size in the header can be missing, so what really arrives is counted too.
            nonlocal got
            message = await receive()
            got += len(message.get("body", b""))
            if got > most:
                raise HTTPException(413, TOO_LARGE)
            return message

        await self.app(scope, counted, answer)
