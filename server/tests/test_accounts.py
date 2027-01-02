import jwt
import pytest
from conftest import CODE, LOCK_ID, NEW, ORIGIN, RIGHT, WRONG, World, b64, way

AMNA, BILAL = "amna@mail.example", "bilal@mail.example"


def login(client, email=AMNA, proof=RIGHT):
    return client.post("/api/login", json={"email": email, "proof": b64(proof)})


def test_a_diary_begins_without_a_password_and_is_sealed_all_the_same(world: World):
    one = world.device()
    begun = one.post("/api/start").json()
    assert begun["server"]["box"] is None and begun["email"] is None and begun["lock"] is None
    box = way(RIGHT)["box"]
    made = one.put("/api/me/box", json={"lock_id": LOCK_ID, "box": box}).json()
    assert made == {"email": None, "lock_id": LOCK_ID, "lock": None, "server": {"key": begun["server"]["key"], "box": box}}
    # The same browser gets the same key and box every time. Another one gets nothing.
    assert one.get("/api/me").json() == made
    assert world.device().get("/api/me").status_code == 401
    # The secret is shut away once. A second box would leave everything sealed before it closed for good.
    assert one.put("/api/me/box", json={"lock_id": LOCK_ID, "box": way(RIGHT)["box"]}).status_code == 409
    other = world.device()
    assert other.post("/api/start").json()["server"]["key"] != begun["server"]["key"]


def test_no_password_without_a_confirmed_address(world: World):
    one, new = world.member(), {"password": way(RIGHT), "code": way(CODE)}
    assert one.post("/api/me/password", json=new).status_code == 403
    one.post("/api/me/email", json={"email": AMNA})
    assert one.post("/api/me/password", json=new).status_code == 403
    assert one.put("/api/me/password", json={"proof": b64(RIGHT), "password": way(NEW)}).status_code == 409
    assert one.get("/api/me").json()["lock"] is None and "logins" not in world.db.users.find_one({})


def test_with_a_password_the_server_keeps_its_key_to_itself(world: World):
    one, two = world.reachable(AMNA), world.device()
    before = one.get("/api/me").json()
    two.cookies = one.cookies
    new = {"password": way(RIGHT), "code": way(CODE)}
    after = one.post("/api/me/password", json=new).json()
    assert after == {"email": AMNA, "lock_id": LOCK_ID, "lock": {"password": new["password"]["box"], "code": new["code"]["box"]}, "server": None}
    assert before["server"]["key"] not in one.get("/api/me").text
    # Cookies from before the password are worth nothing.
    assert two.get("/api/me").status_code == 401
    assert one.post("/api/me/password", json=new).status_code == 409
    assert login(world.device()).json() == after


def test_taking_the_password_off_again(world: World):
    one = world.locked(AMNA)
    for wrong in ({}, {"proof": b64(WRONG)}):
        assert one.post("/api/me/password/delete", json=wrong).status_code == 401
    off = one.post("/api/me/password/delete", json={"proof": b64(RIGHT)}).json()
    assert off["lock"] is None and off["server"]["box"] and off["email"] == AMNA
    assert login(world.device()).status_code == 401


def test_the_cookie_is_out_of_reach_of_scripts_and_lasts_when_it_is_all_there_is(world: World):
    said = world.device().post("/api/start").headers["set-cookie"]
    for part in ("__Host-ink-leaf=", "HttpOnly", "Secure", "SameSite=strict", "Path=/", f"Max-Age={400 * 86400}"):
        assert part in said
    assert "Max-Age=2592000" in world.reachable(AMNA).get("/api/me").headers["set-cookie"]


def test_the_database_alone_holds_nothing_that_opens_a_diary(world: World):
    key = world.reachable(AMNA).get("/api/me").json()["server"]["key"]
    world.locked(BILAL)
    kept = list(world.db.users.find({}))
    assert key not in str(kept)
    marks = kept[1]["logins"]
    assert RIGHT not in marks["password"].values() and CODE not in marks["code"].values()


def test_unknown_addresses_look_just_like_known_ones(world: World):
    world.locked(AMNA)
    world.reachable(BILAL)
    device = world.device()
    for email in ("nobody@mail.example", BILAL):
        a, b = (device.post("/api/login/salt", json={"email": email}).json() for _ in range(2))
        assert a == b and a["rounds"] == 600_000 and len(a["salt"]) == 24
        assert device.post("/api/recover/salt", json={"email": email}).json() != a
    said = [login(device, email, WRONG) for email in (AMNA, BILAL, "nobody@mail.example")]
    assert {(r.status_code, r.text) for r in said} == {(401, '{"detail":"That does not match."}')}


@pytest.mark.parametrize("how", ["other secret", "none", "too old", "no cookie"])
def test_a_forged_cookie_is_refused(world: World, how: str):
    world.member()
    note = {"sub": str(world.db.users.find_one({})["_id"]), "ver": 1, "exp": 1 if how == "too old" else 4_000_000_000}
    token = {
        "other secret": lambda: jwt.encode(note, "x" * 40, "HS256"),
        "none": lambda: jwt.encode(note, None, "none"),
        "too old": lambda: jwt.encode(note, "t" * 40, "HS256"),
        "no cookie": lambda: "",
    }[how]()
    assert world.device().get("/api/me", headers={"Cookie": f"__Host-ink-leaf={token}"}).status_code == 401


def test_changing_the_password_signs_every_other_device_out(world: World):
    one, two = world.locked(AMNA), world.device()
    login(two)
    before, new = one.get("/api/me").json()["lock"], way(NEW)
    assert one.put("/api/me/password", json={"proof": b64(WRONG), "password": new}).status_code == 401
    after = one.put("/api/me/password", json={"proof": b64(RIGHT), "password": new}).json()["lock"]
    assert after == {**before, "password": new["box"]}
    assert one.get("/api/me").status_code == 200 and two.get("/api/me").status_code == 401
    assert login(two).status_code == 401 and login(two, proof=NEW).status_code == 200


def test_the_code_on_paper_still_gets_back_in(world: World):
    old = world.locked(AMNA)
    lock, device, who = old.get("/api/me").json()["lock"], world.device(), {"email": AMNA, "proof": b64(CODE)}
    assert device.post("/api/recover/open", json=who | {"proof": b64(RIGHT)}).status_code == 401
    opened = device.post("/api/recover/open", json=who).json()
    assert opened["lock"] == lock and opened["server"] is None and device.get("/api/me").status_code == 401
    new = way(NEW)
    assert device.post("/api/recover", json=who | {"password": new}).json()["lock"]["password"] == new["box"]
    assert device.get("/api/me").status_code == 200 and old.get("/api/me").status_code == 401
    # And it can be replaced.
    other = way(WRONG)
    assert device.put("/api/me/code", json={"proof": b64(NEW), "code": other}).json()["lock"]["code"] == other["box"]
    assert world.device().post("/api/recover/open", json=who).status_code == 401


def test_logging_out_here_and_everywhere(world: World):
    one, two = world.locked(AMNA), world.device()
    login(two)
    one.post("/api/logout")
    assert one.get("/api/me").status_code == 401 and two.get("/api/me").status_code == 200
    login(one)
    two.post("/api/logout/everywhere")
    assert one.get("/api/me").status_code == 401 and two.get("/api/me").status_code == 401


def test_deleting_an_account_takes_its_diary_along_and_nobody_elses(world: World):
    amna, bilal, guest = world.locked(AMNA), world.locked(BILAL), world.member()
    for who in (amna, bilal, guest):
        put = who.put("/api/things/" + "a" * 32, content=b"s" * 40, headers={"X-Kind": "day", "X-About": b64(b"a" * 30), "If-None-Match": "*"})
        assert put.status_code == 200
    assert amna.post("/api/me/delete", json={}).status_code == 401 and amna.post("/api/me/delete", json={"proof": b64(WRONG)}).status_code == 401
    assert amna.post("/api/me/delete", json={"proof": b64(RIGHT)}).status_code == 204
    assert guest.post("/api/me/delete", json={}).status_code == 204
    assert amna.get("/api/me").status_code == 401 and login(amna).status_code == 401
    assert world.db.things.count_documents({}) == 1 and len(bilal.get("/api/things").json()) == 1


def test_guessing_is_slowed_down_from_one_place_and_from_many(world: World):
    world.locked(AMNA)
    world.locked(BILAL)
    one = world.device()
    assert [login(one, proof=WRONG).status_code for _ in range(21)] == [401] * 20 + [429]
    assert int(login(one).headers["Retry-After"]) > 0
    # Somewhere else is still welcome, until there have been 30 guesses at this address from anywhere.
    many = [login(world.device(f"10.1.0.{n}"), proof=WRONG).status_code for n in range(11)]
    assert many == [401] * 10 + [429]
    assert login(world.device("10.2.0.1"), BILAL).status_code == 200


def test_getting_it_right_clears_the_guesses(world: World):
    world.locked(AMNA)
    for n in range(4):
        device = world.device(f"10.1.0.{n}")
        assert [login(device, proof=WRONG).status_code for _ in range(9)] == [401] * 9
        assert login(device).status_code == 200


def test_beginnings_are_slowed_down_and_can_be_closed(world: World, monkeypatch: pytest.MonkeyPatch):
    from inkleaf.settings import settings

    one = world.device()
    assert [one.post("/api/start").status_code for _ in range(11)] == [201] * 10 + [429]
    monkeypatch.setenv("OPEN_SIGNUP", "false")
    settings.cache_clear()
    assert world.device().post("/api/start").status_code == 403


def test_beginnings_that_went_nowhere_are_cleared_away(world: World):
    world.device().post("/api/start")
    world.member()
    assert [("unfinished" in u, "box" in u) for u in world.db.users.find({})] == [(True, False), (False, True)]
    assert any(k.startswith("unfinished") and i.get("expireAfterSeconds") == 0 for k, i in world.db.users.index_information().items())


def test_a_wrong_shape_is_refused_without_repeating_what_was_sent(world: World):
    one, good = world.reachable(AMNA), way(RIGHT)
    for wrong in (
        {**good, "extra": 1},
        {"login": good["login"], "box": {**good["box"], "rounds": 1000}},
        {"login": {**good["login"], "proof": "my real password"}, "box": good["box"]},
        {"login": {**good["login"], "salt": good["box"]["salt"]}, "box": good["box"]},
    ):
        said = one.post("/api/me/password", json={"password": wrong, "code": way(CODE)})
        assert said.status_code == 422 and "my real password" not in said.text
    assert one.post("/api/login/salt", json={"email": {"$ne": None}}).status_code == 422


def test_other_websites_are_turned_away(world: World):
    one = world.member()
    assert one.post("/api/logout/everywhere", headers={"Origin": "https://evil.example"}).status_code == 403
    assert one.get("/api/me").status_code == 200
    assert "access-control-allow-origin" not in one.get("/api/me", headers={"Origin": "https://evil.example"}).headers
    assert one.get("/api/me").headers["access-control-allow-origin"] == ORIGIN


@pytest.mark.parametrize("wrong", [
    {"JWT_SECRET": "short-one"}, {"RECOVERY_KEY": "short-one"}, {"RECOVERY_KEY": "t" * 40}, {"MAIL_FROM": ""}, {"SMTP_USER": "me"},
])
def test_it_will_not_start_with_settings_that_are_not_safe(monkeypatch: pytest.MonkeyPatch, post, wrong: dict):
    from inkleaf.settings import Settings

    for key, value in {"JWT_SECRET": "t" * 40, "ORIGINS": ORIGIN}.items():
        monkeypatch.setenv(key, value)
    Settings()  # type: ignore[call-arg]
    for key, value in wrong.items():
        monkeypatch.setenv(key, value)
    with pytest.raises(ValueError) as said:
        Settings()  # type: ignore[call-arg]
    assert "short-one" not in str(said.value) and "t" * 40 not in str(said.value)
