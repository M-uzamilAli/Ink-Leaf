import jwt
import pytest
from conftest import ORIGIN, World, b64, sign_up, way

RIGHT, CODE, WRONG, NEW = b"p" * 32, b"c" * 32, b"w" * 32, b"n" * 32


def login(client, username="amna", proof=RIGHT):
    return client.post("/api/login", json={"username": username, "proof": b64(proof)})


def test_a_new_account_is_logged_in_and_another_device_gets_the_same_lock(world: World):
    sent = sign_up("amna")
    one = world.device()
    made = one.post("/api/register", json=sent)
    assert made.status_code == 201
    assert made.json()["lock"] == {"id": sent["lock_id"], "password": sent["password"]["box"], "code": sent["code"]["box"]}
    assert one.get("/api/me").json() == made.json()
    two = world.device()
    assert two.get("/api/me").status_code == 401
    assert two.post("/api/login/salt", json={"username": " AMNA "}).json()["salt"] == sent["password"]["login"]["salt"]
    assert login(two).json() == made.json()


def test_the_cookie_is_out_of_reach_of_scripts_and_other_sites(world: World):
    said = world.device().post("/api/register", json=sign_up("amna")).headers["set-cookie"]
    for part in ("__Host-ink-leaf=", "HttpOnly", "Secure", "SameSite=strict", "Path=/", "Max-Age=2592000"):
        assert part in said


def test_nothing_that_could_open_a_diary_is_stored(world: World):
    world.member("amna")
    kept = world.db.users.find_one({})
    assert RIGHT not in str(kept).encode() and RIGHT not in kept["logins"]["password"].values()
    assert CODE not in kept["logins"]["code"].values()


def test_a_name_can_be_taken_only_once(world: World):
    world.member("amna")
    assert world.device().post("/api/register", json=sign_up("Amna")).status_code == 409


def test_unknown_names_look_just_like_known_ones(world: World):
    world.member("amna")
    device = world.device()
    a, b = (device.post("/api/login/salt", json={"username": "nobody"}).json() for _ in range(2))
    assert a == b and a["rounds"] == 600_000 and len(a["salt"]) == 24
    assert device.post("/api/recover/salt", json={"username": "nobody"}).json() != a
    wrong, unknown = login(device, "amna", WRONG), login(device, "nobody", WRONG)
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json()) == (401, {"detail": "That does not match."})


@pytest.mark.parametrize("how", ["other secret", "none", "too old", "no cookie"])
def test_a_forged_cookie_is_refused(world: World, how: str):
    world.member("amna")
    note = {"sub": str(world.db.users.find_one({})["_id"]), "ver": 1, "exp": 1 if how == "too old" else 4_000_000_000}
    token = {
        "other secret": lambda: jwt.encode(note, "x" * 40, "HS256"),
        "none": lambda: jwt.encode(note, None, "none"),
        "too old": lambda: jwt.encode(note, "t" * 40, "HS256"),
        "no cookie": lambda: "",
    }[how]()
    assert world.device().get("/api/me", headers={"Cookie": f"__Host-ink-leaf={token}"}).status_code == 401


def test_changing_the_password_signs_every_other_device_out(world: World):
    one, two = world.member("amna"), world.device()
    login(two)
    before = one.get("/api/me").json()["lock"]
    new = way(NEW)
    assert one.put("/api/me/password", json={"proof": b64(WRONG), "password": new}).status_code == 401
    after = one.put("/api/me/password", json={"proof": b64(RIGHT), "password": new}).json()["lock"]
    assert after == {**before, "password": new["box"]}
    assert one.get("/api/me").status_code == 200 and two.get("/api/me").status_code == 401
    assert login(two).status_code == 401 and login(two, proof=NEW).status_code == 200


def test_a_forgotten_password_is_replaced_with_the_recovery_code(world: World):
    old, sent = world.device(), sign_up("amna")
    old.post("/api/register", json=sent)
    device = world.device()
    assert device.post("/api/recover/salt", json={"username": "amna"}).json()["salt"] == sent["code"]["login"]["salt"]
    who = {"username": "amna", "proof": b64(CODE)}
    assert device.post("/api/recover/open", json=who | {"proof": b64(RIGHT)}).status_code == 401
    assert device.post("/api/recover/open", json=who).json()["lock"]["code"] == sent["code"]["box"]
    assert device.get("/api/me").status_code == 401
    new = way(NEW)
    assert device.post("/api/recover", json=who | {"password": new}).json()["lock"]["password"] == new["box"]
    assert device.get("/api/me").status_code == 200 and old.get("/api/me").status_code == 401
    assert login(world.device(), proof=NEW).status_code == 200 and login(world.device()).status_code == 401


def test_a_new_recovery_code_replaces_the_old_one(world: World):
    one, new = world.member("amna"), way(NEW)
    assert one.put("/api/me/code", json={"proof": b64(RIGHT), "code": new}).json()["lock"]["code"] == new["box"]
    device = world.device()
    assert device.post("/api/recover/open", json={"username": "amna", "proof": b64(CODE)}).status_code == 401
    assert device.post("/api/recover/open", json={"username": "amna", "proof": b64(NEW)}).status_code == 200


def test_logging_out_here_and_everywhere(world: World):
    one, two = world.member("amna"), world.device()
    login(two)
    one.post("/api/logout")
    assert one.get("/api/me").status_code == 401 and two.get("/api/me").status_code == 200
    login(one)
    two.post("/api/logout/everywhere")
    assert one.get("/api/me").status_code == 401 and two.get("/api/me").status_code == 401


def test_deleting_an_account_takes_its_diary_along_and_nobody_elses(world: World):
    amna, bilal = world.member("amna"), world.member("bilal")
    for who in (amna, bilal):
        put = who.put("/api/things/" + "a" * 32, content=b"s" * 40, headers={"X-Kind": "day", "X-About": b64(b"a" * 30), "If-None-Match": "*"})
        assert put.status_code == 200
    assert amna.post("/api/me/delete", json={"proof": b64(WRONG)}).status_code == 401
    assert amna.post("/api/me/delete", json={"proof": b64(RIGHT)}).status_code == 204
    assert amna.get("/api/me").status_code == 401 and login(amna).status_code == 401
    assert world.db.things.count_documents({}) == 1 and len(bilal.get("/api/things").json()) == 1


def test_guessing_is_slowed_down_from_one_place_and_from_many(world: World):
    world.member("amna")
    one = world.device()
    said = [login(one, proof=WRONG).status_code for _ in range(21)]
    assert said == [401] * 20 + [429]
    assert int(login(one).headers["Retry-After"]) > 0
    # Somewhere else is still welcome, until there have been 30 guesses at this name from anywhere.
    many = [login(world.device(f"10.1.0.{n}"), proof=WRONG).status_code for n in range(11)]
    assert many == [401] * 10 + [429]
    world.member("bilal")
    assert login(world.device("10.2.0.1"), "bilal").status_code == 200


def test_getting_it_right_clears_the_guesses(world: World):
    world.member("amna")
    for n in range(4):
        device = world.device(f"10.1.0.{n}")
        assert [login(device, proof=WRONG).status_code for _ in range(9)] == [401] * 9
        assert login(device).status_code == 200


def test_sign_ups_are_slowed_down_and_can_be_closed(world: World, monkeypatch: pytest.MonkeyPatch):
    from inkleaf.settings import settings

    one = world.device()
    said = [one.post("/api/register", json=sign_up(f"user{n}")).status_code for n in range(11)]
    assert said == [201] * 10 + [429]
    monkeypatch.setenv("OPEN_SIGNUP", "false")
    settings.cache_clear()
    assert world.device().post("/api/register", json=sign_up("late")).status_code == 403


def test_a_wrong_shape_is_refused_without_repeating_what_was_sent(world: World):
    device = world.device()
    for wrong in (
        {"username": "a b"},
        {"username": {"$ne": None}},
        {"password": {**way(RIGHT), "extra": 1}},
        {"password": {"login": way(RIGHT)["login"], "box": {**way(RIGHT)["box"], "rounds": 1000}}},
        {"password": {"login": {**way(RIGHT)["login"], "proof": "my real password"}, "box": way(RIGHT)["box"]}},
    ):
        said = device.post("/api/register", json=sign_up("amna") | wrong)
        assert said.status_code == 422 and "my real password" not in said.text
    same = way(RIGHT)
    same["login"]["salt"] = same["box"]["salt"]
    assert device.post("/api/register", json=sign_up("amna") | {"password": same}).status_code == 422


def test_other_websites_are_turned_away(world: World):
    one = world.member("amna")
    assert one.post("/api/logout/everywhere", headers={"Origin": "https://evil.example"}).status_code == 403
    assert one.get("/api/me").status_code == 200
    assert "access-control-allow-origin" not in one.get("/api/me", headers={"Origin": "https://evil.example"}).headers
    assert one.get("/api/me").headers["access-control-allow-origin"] == ORIGIN


def test_it_will_not_start_with_a_short_secret(monkeypatch: pytest.MonkeyPatch):
    from inkleaf.settings import Settings

    with pytest.raises(ValueError, match="32 characters") as said:
        Settings(jwt_secret="short-one", origins=ORIGIN)  # type: ignore[arg-type]
    assert "short-one" not in str(said.value)
