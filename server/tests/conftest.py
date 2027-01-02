"""These run against a real MongoDB, in a database of their own that is thrown away afterwards."""

import base64
import os
import re
import secrets
import socketserver
import threading
import time
from collections.abc import Iterator
from email import message_from_bytes
from email.message import Message
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pymongo import MongoClient

MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://127.0.0.1:27017")
ORIGIN = "https://diary.example"


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def way(proof: bytes) -> dict:
    return {
        "login": {"salt": b64(secrets.token_bytes(16)), "rounds": 600_000, "proof": b64(proof)},
        "box": {"salt": b64(secrets.token_bytes(16)), "rounds": 600_000, "iv": b64(secrets.token_bytes(12)), "data": b64(secrets.token_bytes(48))},
    }


RIGHT, WRONG, NEW = b"p" * 32, b"w" * 32, b"n" * 32
LOCK_ID = "0f8fad5b-d9cb-469f-a165-70867728950e"


def code_in(letter: str) -> str:
    found = re.search(r"code is ([A-Z0-9]{4}-[A-Z0-9]{4})", letter)
    assert found
    return found[1]


class World:
    """The server, and any number of devices talking to it."""

    def __init__(self, app, first: TestClient, db, post: "Post") -> None:
        self.app, self.first, self.db, self.post, self.made = app, first, db, post, 1

    def device(self, address: str | None = None) -> TestClient:
        self.made += 1
        # Shares the running server, but has its own cookies and address.
        client = TestClient(self.app, base_url=ORIGIN, client=(address or f"10.0.0.{self.made}", 1), headers={"Origin": ORIGIN})
        client.portal = self.first.portal
        return client

    def code(self, email: str) -> str:
        assert self.device().post("/api/email", json={"email": email}).status_code == 202
        return code_in(self.post.to(email)[-1])

    def begun(self, email: str) -> TestClient:
        """Just confirmed an address. Nothing is sealed yet."""
        client = self.device()
        assert client.post("/api/email/open", json={"email": email, "code": self.code(email)}).json()["email"] == email
        return client

    def member(self, email: str = "someone@mail.example") -> TestClient:
        """With an account, but no password."""
        client = self.begun(email)
        assert client.put("/api/me/box", json={"lock_id": LOCK_ID, "box": way(RIGHT)["box"]}).status_code == 200
        return client

    def locked(self, email: str) -> TestClient:
        """With an account and a password."""
        client = self.member(email)
        assert client.put("/api/me/password", json={"password": way(RIGHT)}).status_code == 200
        return client


class Post(socketserver.ThreadingTCPServer):
    """A small mail service that keeps every letter it is given."""

    daemon_threads = True

    def __init__(self) -> None:
        self.letters: list[Message] = []
        self.heard: list[str] = []
        self.working = True
        super().__init__(("127.0.0.1", 0), _Counter)

    def to(self, address: str) -> list[str]:
        return [str(m.get_payload()) for m in self.letters if m["To"] == address]


class _Counter(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        post: Post = self.server  # type: ignore[assignment]
        self.wfile.write(b"220 hello\r\n")
        while line := self.rfile.readline().decode().strip():
            post.heard.append(line)
            word = line.split()[0].upper()
            if word == "DATA":
                self.wfile.write(b"354 go on\r\n")
                letter = b""
                while (part := self.rfile.readline()) != b".\r\n":
                    letter += part
                post.letters.append(message_from_bytes(letter))
            elif word == "RCPT" and not post.working:
                self.wfile.write(b"550 no\r\n")
                continue
            self.wfile.write(b"221 bye\r\n" if word == "QUIT" else b"250 ok\r\n")
            if word == "QUIT":
                return


@pytest.fixture
def post(monkeypatch: pytest.MonkeyPatch) -> Iterator[Post]:
    with Post() as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for key, value in {"SMTP_HOST": "127.0.0.1", "SMTP_PORT": str(server.server_address[1]), "SMTP_SECURITY": "off", "MAIL_FROM": "Ink-Leaf <diary@diary.example>", "RECOVERY_KEY": "r" * 40}.items():
            monkeypatch.setenv(key, value)
        yield server
        server.shutdown()


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch, post: Post) -> Iterator[World]:
    name = f"inkleaf_test_{secrets.token_hex(6)}"
    for key, value in {"MONGO_URL": MONGO, "MONGO_DB": name, "JWT_SECRET": "t" * 40, "ORIGINS": ORIGIN, "QUOTA_MB": "1", "LOCAL": "false"}.items():
        monkeypatch.setenv(key, value)
    # The clock of the limits stands still, so no test is caught by a new minute beginning.
    now = time.time()
    monkeypatch.setattr("inkleaf.limits.time", SimpleNamespace(time=lambda: now))
    from inkleaf.main import build
    from inkleaf.settings import settings

    settings.cache_clear()
    with MongoClient(MONGO, serverSelectionTimeoutMS=3000) as mongo:
        try:
            app = build()
            with TestClient(app, base_url=ORIGIN, client=("10.0.0.1", 1)) as first:
                yield World(app, first, mongo[name], post)
        finally:
            mongo.drop_database(name)
            settings.cache_clear()
