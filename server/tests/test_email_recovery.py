import re
from datetime import UTC, datetime, timedelta

import pytest
from conftest import ORIGIN, Post, World, b64, way
from test_accounts import CODE, NEW, RIGHT, WRONG, login

MAIL = "amna@mail.example"


def code_in(letter: str) -> str:
    found = re.search(r"code is ([A-Z0-9]{4}-[A-Z0-9]{4})", letter)
    assert found
    return found[1]


def other(code: str) -> str:
    return code[:-1] + ("3" if code[-1] == "2" else "2")


def with_email(world: World, post: Post, username: str = "amna", mail: str = MAIL) -> tuple:
    """Someone who can get back in by email. Gives their device, the key and the box."""
    one = world.member(username)
    key = one.post("/api/me/email", json={"proof": b64(RIGHT), "email": mail}).json()["key"]
    box = way(RIGHT)["box"]
    said = one.post("/api/me/email/confirm", json={"code": code_in(post.to(mail)[-1]), "box": box})
    assert said.status_code == 200 and said.json()["email"] == mail
    return one, key, box


def ask(world: World, username: str = "amna"):
    return world.device().post("/api/recover/email", json={"username": username})


def test_a_forgotten_password_is_replaced_with_a_code_by_email(post: Post, world: World):
    old, key, box = with_email(world, post)
    device = world.device()
    assert ask(world).status_code == 202
    code = code_in(post.to(MAIL)[-1])
    opened = device.post("/api/recover/email/open", json={"username": "amna", "code": code.lower().replace("-", " ")})
    assert opened.json() == {"lock_id": old.get("/api/me").json()["lock"]["id"], "box": box, "key": key}
    assert device.get("/api/me").status_code == 401
    before, new = old.get("/api/me").json()["lock"], way(NEW)
    done = device.post("/api/recover/email/finish", json={"username": "amna", "code": code, "password": new})
    assert done.json()["lock"] == {**before, "password": new["box"]}
    assert device.get("/api/me").status_code == 200 and old.get("/api/me").status_code == 401
    assert login(world.device(), proof=NEW).status_code == 200 and login(world.device()).status_code == 401
    assert "was just changed" in post.to(MAIL)[-1]
    # Used up, and the address still works the next time.
    assert device.post("/api/recover/email/open", json={"username": "amna", "code": code}).status_code == 401
    ask(world)
    assert device.post("/api/recover/email/open", json={"username": "amna", "code": code_in(post.to(MAIL)[-1])}).json()["key"] == key


def test_an_address_counts_only_once_it_is_confirmed(post: Post, world: World):
    one = world.member("amna")
    assert one.post("/api/me/email", json={"proof": b64(WRONG), "email": MAIL}).status_code == 401 and not post.letters
    one.post("/api/me/email", json={"proof": b64(RIGHT), "email": MAIL})
    assert one.get("/api/me").json()["email"] is None
    ask(world)
    assert len(post.letters) == 1
    code = code_in(post.to(MAIL)[0])
    assert one.post("/api/me/email/confirm", json={"code": other(code), "box": way(RIGHT)["box"]}).status_code == 401
    # The code is for the one who asked, not for anyone else.
    assert world.member("bilal").post("/api/me/email/confirm", json={"code": code, "box": way(RIGHT)["box"]}).status_code == 401
    assert one.post("/api/me/email/confirm", json={"code": code, "box": way(RIGHT)["box"]}).status_code == 200


def test_the_database_alone_does_not_hold_the_key_or_the_codes(post: Post, world: World):
    _, key, _ = with_email(world, post)
    ask(world)
    kept = str(world.db.users.find_one({}))
    code = code_in(post.to(MAIL)[-1])
    assert key not in kept and code not in kept and code.replace("-", "") not in kept


def test_strangers_cannot_tell_who_has_an_account_or_an_address(post: Post, world: World):
    with_email(world, post)
    world.member("bilal")
    before = len(post.letters)
    said = [(r.status_code, r.text) for r in (ask(world, name) for name in ("amna", "bilal", "nobody"))]
    assert said[0] == said[1] == said[2] and len(post.letters) == before + 1
    device = world.device()
    wrong = [device.post("/api/recover/email/open", json={"username": name, "code": "AAAA-AAAA"}) for name in ("amna", "bilal", "nobody")]
    assert {(r.status_code, r.text) for r in wrong} == {(401, '{"detail":"That code does not match, or is too old."}')}


def test_a_code_grows_old_and_can_be_guessed_only_so_often(post: Post, world: World):
    with_email(world, post)
    ask(world)
    code = code_in(post.to(MAIL)[-1])
    world.db.users.update_one({}, {"$set": {"reset.until": datetime.now(UTC) - timedelta(seconds=1)}})
    assert world.device().post("/api/recover/email/open", json={"username": "amna", "code": code}).status_code == 401
    ask(world)
    code = code_in(post.to(MAIL)[-1])
    for _ in range(10):
        assert world.device().post("/api/recover/email/open", json={"username": "amna", "code": other(code)}).status_code == 401
    assert world.device().post("/api/recover/email/open", json={"username": "amna", "code": code}).status_code == 401


def test_a_newer_change_makes_older_codes_worthless(post: Post, world: World):
    one, _, _ = with_email(world, post)
    ask(world)
    code = code_in(post.to(MAIL)[-1])
    one.put("/api/me/password", json={"proof": b64(RIGHT), "password": way(NEW)})
    assert world.device().post("/api/recover/email/open", json={"username": "amna", "code": code}).status_code == 401


def test_the_address_can_be_taken_away_again(post: Post, world: World):
    one, _, _ = with_email(world, post)
    ask(world)
    code = code_in(post.to(MAIL)[-1])
    assert one.post("/api/me/email/delete", json={"proof": b64(WRONG)}).status_code == 401
    assert one.post("/api/me/email/delete", json={"proof": b64(RIGHT)}).json()["email"] is None
    assert "email" not in world.db.users.find_one({}) and MAIL not in str(world.db.users.find_one({}))
    assert world.device().post("/api/recover/email/open", json={"username": "amna", "code": code}).status_code == 401
    count = len(post.letters)
    ask(world)
    assert len(post.letters) == count
    # The code on paper is another way in, and is not touched.
    assert world.device().post("/api/recover/open", json={"username": "amna", "proof": b64(CODE)}).status_code == 200


def test_nobody_can_be_flooded_with_letters(post: Post, world: World):
    with_email(world, post)
    assert [ask(world).status_code for _ in range(6)] == [202] * 5 + [429]
    assert [ask(world, "nobody").status_code for _ in range(6)] == [202] * 5 + [429]
    said = [world.member(f"user{n}").post("/api/me/email", json={"proof": b64(RIGHT), "email": "victim@mail.example"}).status_code for n in range(6)]
    assert said == [200] * 5 + [429]


@pytest.mark.parametrize("wrong", ["no-at-sign", "a@b", "a@b.c\r\nBcc: x@y.z", "a@b.c, x@y.z", "a b@c.d", "<a@b.c>"])
def test_only_one_plain_address_is_taken(post: Post, world: World, wrong: str):
    assert world.member("amna").post("/api/me/email", json={"proof": b64(RIGHT), "email": wrong}).status_code == 422
    assert not post.letters


def test_it_says_so_when_a_letter_cannot_be_sent(post: Post, world: World):
    one = world.member("amna")
    post.working = False
    assert one.post("/api/me/email", json={"proof": b64(RIGHT), "email": MAIL}).status_code == 502
    assert one.get("/api/me").json()["email"] is None


def test_it_never_sends_over_a_line_that_cannot_be_encrypted(monkeypatch: pytest.MonkeyPatch, post: Post):
    from inkleaf.mail import NotSent, send
    from inkleaf.settings import Settings

    for key, value in {"SMTP_SECURITY": "starttls", "SMTP_USER": "me", "SMTP_PASSWORD": "hush-hush", "JWT_SECRET": "t" * 40, "ORIGINS": ORIGIN}.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(NotSent):
        send(Settings(), MAIL, "Hello", "Hello")  # type: ignore[call-arg]
    assert not post.letters and not any("AUTH" in line or "MAIL" in line for line in post.heard)


def test_without_a_mail_service_it_is_simply_not_offered(world: World):
    one = world.member("amna")
    assert one.post("/api/me/email", json={"proof": b64(RIGHT), "email": MAIL}).status_code == 503
    assert ask(world).status_code == 503


@pytest.mark.parametrize("missing", [{"MAIL_FROM": ""}, {"RECOVERY_KEY": "short"}, {"RECOVERY_KEY": "t" * 40}, {"SMTP_USER": "me"}])
def test_it_will_not_start_with_half_the_mail_settings(monkeypatch: pytest.MonkeyPatch, post: Post, missing: dict):
    from inkleaf.settings import Settings

    for key, value in ({"JWT_SECRET": "t" * 40, "ORIGINS": ORIGIN} | missing).items():
        monkeypatch.setenv(key, value)
    with pytest.raises(ValueError):
        Settings()  # type: ignore[call-arg]
