import secrets
from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import World, b64

NAME = "ab" * 16
URL = f"/api/things/{NAME}"
ABOUT = b64(b"a" * 40)


def put(client, body: bytes, etag: str | None = None, url: str = URL, kind: str = "day", **more: str):
    seen = {"If-Match": etag} if etag else {"If-None-Match": "*"}
    return client.put(url, content=body, headers={"X-Kind": kind, "X-About": ABOUT, **seen, **more})


def test_what_is_saved_comes_back_exactly_on_another_device(world: World):
    one, body = world.member(), secrets.token_bytes(300_000)
    etag = put(one, body, kind="photo").json()["etag"]
    back = one.get(URL)
    assert back.content == body and (back.headers["etag"], back.headers["x-kind"], back.headers["x-about"]) == (etag, "photo", ABOUT)
    assert back.headers["cache-control"] == "no-store"
    assert one.get("/api/things").json() == [{"id": NAME, "kind": "photo", "etag": etag, "size": 300_040, "about": ABOUT}]


def test_one_person_cannot_reach_what_is_someone_elses(world: World):
    amna, bilal = world.member(), world.member("bilal@mail.example")
    etag = put(amna, b"x" * 40).json()["etag"]
    assert bilal.get("/api/things").json() == [] and bilal.get(URL).status_code == 404
    assert put(bilal, b"y" * 40, etag).status_code == 412
    assert bilal.delete(URL, headers={"If-Match": etag}).status_code == 204
    assert put(bilal, b"z" * 40).status_code == 200
    assert amna.get(URL).content == b"x" * 40
    nobody = world.device()
    assert [nobody.get("/api/things").status_code, nobody.get(URL).status_code, put(nobody, b"x" * 40).status_code] == [401] * 3


def test_an_older_device_cannot_write_over_newer_writing(world: World):
    one = world.member()
    first = put(one, b"1" * 40).json()["etag"]
    second = put(one, b"2" * 40, first).json()["etag"]
    assert first != second
    assert put(one, b"3" * 40, first).status_code == 412 and put(one, b"3" * 40).status_code == 412
    assert one.delete(URL, headers={"If-Match": first}).status_code == 412
    assert one.get(URL).content == b"2" * 40
    assert one.delete(URL, headers={"If-Match": second}).status_code == 204 and one.get(URL).status_code == 404
    assert one.delete(URL, headers={"If-Match": second}).status_code == 204
    assert put(one, b"4" * 40, second).status_code == 412


def test_sending_the_same_thing_twice_is_fine(world: World):
    one = world.member()
    first = put(one, b"1" * 40).json()["etag"]
    assert put(one, b"1" * 40).json()["etag"] == first
    second = put(one, b"2" * 40, first).json()["etag"]
    assert put(one, b"2" * 40, first).json()["etag"] == second


def test_of_many_at_the_same_moment_only_one_wins(world: World):
    one = world.member()
    first = put(one, b"0" * 40).json()["etag"]
    bodies = [bytes([65 + n]) * 40 for n in range(8)]
    with ThreadPoolExecutor(8) as pool:
        said = list(pool.map(lambda b: put(one, b, first).status_code, bodies))
    assert sorted(said) == [200] + [412] * 7
    assert one.get(URL).content == bodies[said.index(200)]


def test_it_must_say_what_it_last_saw(world: World):
    one = world.member()
    plain = {"X-Kind": "day", "X-About": ABOUT}
    assert one.put(URL, content=b"x" * 40, headers=plain).status_code == 428
    assert one.put(URL, content=b"x" * 40, headers=plain | {"If-None-Match": '"abc"'}).status_code == 428
    assert one.delete(URL).status_code == 422


@pytest.mark.parametrize(("body", "more", "url"), [
    (b"short", {}, URL),
    (b"x" * 40, {"X-About": "not base64!"}, URL),
    (b"x" * 40, {"X-About": b64(b"a" * 1100)}, URL),
    (b"x" * 40, {"X-Kind": "film"}, URL),
    (b"x" * 40, {}, "/api/things/2027-01-02"),
])
def test_what_does_not_look_sealed_is_refused(world: World, body: bytes, more: dict, url: str):
    assert put(world.member(), body, url=url, **more).status_code == 422


def test_there_is_only_so_much_room(world: World):
    one, half = world.member(), b"x" * 600_000
    etag = put(one, half).json()["etag"]
    other = "/api/things/" + "cd" * 16
    assert put(one, half, url=other).status_code == 507
    # Writing the same thing again does not count twice.
    assert put(one, b"y" * 600_000, etag).status_code == 200
    assert put(world.member("bilal@mail.example"), half).status_code == 200


def test_too_large_is_turned_away_whether_or_not_it_says_so(world: World):
    one = world.member()
    big = b"x" * (15 * 1024 * 1024 + 1)
    assert put(one, big).status_code == 413
    assert put(one, (big[i : i + 1_000_000] for i in range(0, len(big), 1_000_000))).status_code == 413  # type: ignore[arg-type]
    assert one.post("/api/login", content=b" " * 20_000).status_code == 413
    assert one.post("/api/login", content=(b" " * 9_000 for _ in range(2))).status_code == 413


def test_the_list_never_reads_the_photos_themselves(world: World):
    one = world.member()
    put(one, b"x" * 1000)
    user = world.db.users.find_one({})["_id"]
    shown = {"_id": 0, "id": 1, "kind": 1, "rev": 1, "size": 1, "about": 1}
    ran = world.db.things.find({"user": user}, shown).hint("list").explain()["executionStats"]
    assert (ran["nReturned"], ran["totalDocsExamined"]) == (1, 0)


def test_asking_too_often_is_slowed_down(world: World):
    one = world.member()
    user = world.db.users.find_one({})["_id"]
    one.get("/api/things")
    world.db.tries.update_many({"_id": {"$regex": f"^things.{user}"}}, {"$set": {"n": 599}})
    assert [one.get("/api/things").status_code for _ in range(2)] == [200, 429]


def test_old_counters_are_cleared_away_by_themselves(world: World):
    assert any(i.get("expireAfterSeconds") == 0 for i in world.db.tries.index_information().values())


def test_it_says_so_when_the_storage_is_gone(world: World, monkeypatch: pytest.MonkeyPatch):
    from pymongo.errors import ServerSelectionTimeoutError

    assert world.first.get("/api/health").json() == {"ok": True}

    class Gone:
        async def command(self, _: str):
            raise ServerSelectionTimeoutError("mongodb://user:secret@host")

    monkeypatch.setattr(world.app.state, "db", Gone())
    said = world.first.get("/api/health")
    assert said.status_code == 503 and "secret" not in said.text


def test_nothing_is_taken_before_the_secret_is_shut_away(world: World):
    one = world.begun("someone@mail.example")
    assert put(one, b"x" * 40).status_code == 409 and one.get("/api/things").status_code == 409
