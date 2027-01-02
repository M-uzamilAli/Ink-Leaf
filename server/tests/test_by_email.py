import time
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from conftest import NEW, ORIGIN, RIGHT, WRONG, Post, World, b64, code_in, way
from test_accounts import AMNA, BILAL, login


def other(code: str) -> str:
    return code[:-1] + ("3" if code[-1] == "2" else "2")


def ask(world: World, email: str = AMNA):
    return world.device().post("/api/email", json={"email": email})


def asked(world: World, email: str = AMNA) -> str:
    return world.code(email)


def enter(world: World, code: str, email: str = AMNA, device=None):
    return (device or world.device()).post("/api/email/open", json={"email": email, "code": code})


def test_without_a_password_a_code_by_email_opens_the_diary_elsewhere(world: World):
    one, two = world.member(AMNA), world.device()
    code = asked(world)
    assert enter(world, code.lower().replace("-", " "), device=two).json() == one.get("/api/me").json()
    assert two.get("/api/me").status_code == 200 and one.get("/api/me").status_code == 200
    assert enter(world, code).status_code == 401


def test_a_forgotten_password_one_code_and_you_are_in(world: World):
    one = world.member(AMNA)
    server = one.get("/api/me").json()["server"]
    one.put("/api/me/password", json={"password": way(RIGHT)})
    device, code = world.device(), asked(world)
    # The code gets the box that was there from the beginning, and logs in straight away.
    assert enter(world, code, device=device).json()["server"] == server and device.get("/api/me").status_code == 200
    assert enter(world, code).status_code == 401
    # Nothing else changed: the old password still works, and nobody was logged out.
    assert one.get("/api/me").status_code == 200 and login(world.device()).status_code == 200
    # From there the password can be changed without the old one.
    new, letters = way(NEW), len(world.post.letters)
    assert device.put("/api/me/password", json={"password": new}).json()["password"] == new["box"]
    assert device.get("/api/me").status_code == 200 and one.get("/api/me").status_code == 401
    assert login(world.device(), proof=NEW).status_code == 200 and login(world.device()).status_code == 401
    assert len(world.post.letters) == letters + 1 and "was just changed" in world.post.to(AMNA)[-1]
    # Only once. After that it takes the password again.
    assert device.put("/api/me/password", json={"password": way(WRONG)}).status_code == 401


def test_coming_in_with_a_code_counts_for_an_hour_and_is_not_drawn_out(world: World, monkeypatch: pytest.MonkeyPatch):
    world.locked(AMNA)
    device, now = world.device(), time.time()
    enter(world, asked(world), device=device)
    monkeypatch.setattr("inkleaf.session.time", SimpleNamespace(time=lambda: now + 3500))
    assert device.get("/api/me").status_code == 200
    monkeypatch.setattr("inkleaf.session.time", SimpleNamespace(time=lambda: now + 3700))
    assert device.get("/api/me").status_code == 200
    assert device.put("/api/me/password", json={"password": way(NEW)}).status_code == 401


def test_an_account_begins_only_with_the_right_code_for_that_address(world: World):
    code = asked(world, " AMNA@mail.example ".strip().lower())
    assert enter(world, other(code)).status_code == 401 and enter(world, code, BILAL).status_code == 401
    assert world.db.users.count_documents({}) == 0
    assert enter(world, code, " AMNA@mail.example ").json()["email"] == AMNA


def test_one_address_belongs_to_one_diary(world: World):
    one, two = world.member(AMNA), world.member(BILAL)
    # Asking again with the same address leads to the same diary, not to a second one.
    assert enter(world, asked(world)).json() == one.get("/api/me").json()
    assert two.put("/api/me/email", json={"email": AMNA, "code": asked(world)}).status_code == 409
    assert two.get("/api/me").json()["email"] == BILAL and world.db.users.count_documents({}) == 2


def test_another_address_needs_the_password_and_then_replaces_the_first(world: World):
    one = world.locked(AMNA)
    old, new = asked(world), {"email": BILAL, "code": asked(world, BILAL)}
    for wrong in ({}, {"proof": b64(WRONG)}, {"proof": b64(RIGHT), "code": other(new["code"])}):
        assert one.put("/api/me/email", json=new | wrong).status_code == 401
    assert one.put("/api/me/email", json=new | {"proof": b64(RIGHT)}).json()["email"] == BILAL
    assert enter(world, old).status_code == 401 and enter(world, old, BILAL).status_code == 401
    assert login(world.device()).status_code == 401 and login(world.device(), BILAL).status_code == 200


def test_strangers_cannot_tell_who_has_an_account(world: World):
    world.locked(AMNA)
    world.member(BILAL)
    everyone = (AMNA, BILAL, "nobody@mail.example")
    assert len({(r.status_code, r.text) for r in (ask(world, who) for who in everyone)}) == 1
    # Even the letter does not say.
    assert len({world.post.to(who)[-1].replace(code_in(world.post.to(who)[-1]), "") for who in everyone}) == 1
    said = {(r.status_code, r.text) for r in (enter(world, "AAAA-AAAA", who) for who in everyone)}
    assert said == {(401, '{"detail":"That code does not match, or is too old."}')}


def test_the_codes_are_not_in_the_database(world: World):
    code = asked(world)
    kept = str(world.db.codes.find_one({}))
    assert AMNA in kept and code not in kept and code.replace("-", "") not in kept


def test_a_code_grows_old_and_can_be_guessed_only_so_often(world: World):
    code = asked(world)
    world.db.codes.update_one({}, {"$set": {"until": datetime.now(UTC) - timedelta(seconds=1)}})
    assert enter(world, code).status_code == 401
    code = asked(world)
    assert [enter(world, other(code)).status_code for _ in range(10)] == [401] * 10
    assert enter(world, code).status_code == 401


def test_a_new_password_makes_older_codes_worthless(world: World):
    one = world.locked(AMNA)
    code = asked(world)
    one.put("/api/me/password", json={"proof": b64(RIGHT), "password": way(NEW)})
    assert enter(world, code).status_code == 401


def test_nobody_can_be_flooded_with_letters(world: World):
    assert [ask(world).status_code for _ in range(6)] == [202] * 5 + [429]
    one = world.device()
    assert [one.post("/api/email", json={"email": f"n{n}@mail.example"}).status_code for n in range(11)] == [202] * 10 + [429]


@pytest.mark.parametrize("wrong", ["no-at-sign", "a@b", "a@b.c\r\nBcc: x@y.z", "a@b.c, x@y.z", "a b@c.d", "<a@b.c>"])
def test_only_one_plain_address_is_taken(world: World, wrong: str):
    assert ask(world, wrong).status_code == 422 and not world.post.letters


def test_it_says_so_when_a_letter_cannot_be_sent(world: World):
    world.post.working = False
    assert ask(world).status_code == 502


def test_it_never_sends_over_a_line_that_cannot_be_encrypted(monkeypatch: pytest.MonkeyPatch, post: Post):
    from inkleaf.mail import NotSent, send
    from inkleaf.settings import Settings

    for key, value in {"SMTP_SECURITY": "starttls", "SMTP_USER": "me", "SMTP_PASSWORD": "hush-hush", "JWT_SECRET": "t" * 40, "ORIGINS": ORIGIN}.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(NotSent):
        send(Settings(), AMNA, "Hello", "Hello")  # type: ignore[call-arg]
    assert not post.letters and not any("AUTH" in line or "MAIL" in line for line in post.heard)


def test_without_a_mail_service_nobody_new_comes_in_but_the_rest_goes_on(world: World, monkeypatch: pytest.MonkeyPatch):
    from inkleaf.settings import settings

    one = world.locked(AMNA)
    monkeypatch.setenv("SMTP_HOST", "")
    settings.cache_clear()
    assert ask(world).status_code == 503
    assert one.get("/api/me").status_code == 200 and login(world.device()).status_code == 200
