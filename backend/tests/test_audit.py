import os
import socket
import subprocess
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import auth, service, tree
from app import store as s
from main import app

prefix = "/api/v1"
password = os.environ["ADMIN_PASSWORD"]


@pytest.fixture(scope="session", autouse=True)
def setup():
    assert s.table.startswith("TestMenus") and s.local
    auth.init()
    auth.add_user("reader", "VIEWER", password)
    yield
    s.db.delete_table(TableName=s.table)


def signin(name="admin"):
    c = TestClient(app)
    r = c.post(prefix + "/auth/login", json=dict(username=name, password=password))
    assert r.status_code == 200, r.text
    return c


@pytest.fixture(scope="session")
def admin():
    return signin()


class Group:
    def __init__(self, c):
        self.c = c
        self.name = "g" + uuid.uuid4().hex
        self.rev = 0

    def call(self, path="", method="get", data=None, status=200, client=None):
        r = (client or self.c).request(
            method,
            prefix + path,
            params={"group": self.name},
            headers={"If-Match": str(self.rev)},
            json=data,
        )
        assert r.status_code == status, r.text
        obj = r.json()
        if method != "get" and status < 300:
            self.rev = obj["revision"]
        return obj

    def add(self, title="Root", parent=None, **kw):
        return self.call(
            "/menus",
            "post",
            dict(
                title=title,
                slug=title.lower(),
                path="/" + title,
                parent_id=parent,
                **kw,
            ),
            201,
        )["menu_id"]

    def publish(self):
        return self.call("/menus/publish", "post")["revision"]

    def public(self):
        return self.call("/public/tree", client=TestClient(app))["items"]

    def menu(self, id):
        return self.call("/menus/" + id)


@pytest.fixture
def g(admin):
    return Group(admin)


def test_parent_and_children(g):
    a = g.add()
    b = g.add("B", a)
    assert g.menu(b)["parent_id"] == a
    assert g.call("/menus/" + a + "/children")[0]["menu_id"] == b


def test_deep(g):
    id = None
    for n in range(12):
        id = g.add("n" + str(n), id)
    assert len(g.call("/menus/" + id + "/ancestors")) == 11
    rows = g.call("/menus/tree")["items"]
    for n in range(12):
        assert rows[0]["title"] == "n" + str(n)
        rows = rows[0]["children"]


def test_cycle(g):
    a = g.add()
    b = g.add("B", a)
    for parent in [a, b, s.uid()]:
        g.call("/menus/" + a, "patch", {"parent_id": parent}, 422)
    assert g.menu(a)["parent_id"] is None


def test_move(g):
    a = g.add()
    b = g.add("B", a)
    c = g.add("C", b)
    d = g.add("D")
    g.call("/menus/" + a + "/move", "post", {"parent_id": d, "display_order": 1})
    assert [r["menu_id"] for r in g.call("/menus/" + d + "/descendants")] == [a, b, c]


def test_delete(g):
    a = g.add()
    b = g.add("B", a)
    g.add("C", b)
    g.call("/menus/" + a, "delete", status=409)
    for mode, id in [("promote", a), ("recursive", b)]:
        r = g.c.delete(
            prefix + "/menus/" + id,
            params=dict(group=g.name, mode=mode),
            headers={"If-Match": str(g.rev)},
        )
        assert r.status_code == 200
        g.rev += 1
        if mode == "promote":
            assert g.menu(b)["parent_id"] is None
    assert g.call("/menus") == []


def test_order(g):
    g.add()
    b = g.add("B")
    g.call("/menus/reorder", "patch", dict(menu_id=b, display_order=1))
    assert service.MenuService(g.name).rows()[0]["menu_id"] == b


def test_publish_visibility(g):
    a = g.add(required_permissions=["menu.read"])
    g.add("B", a)
    g.add("C", is_active=False)
    g.add("X", is_visible=False)
    g.publish()
    assert g.public() == []
    assert len(g.call("/public/tree")["items"]) == 1


def test_cache(g):
    a = g.add()
    g.publish()
    g.public()
    key = service.cachekey(service.MenuService(g.name).head["live"])
    assert service.cache.exists(key)
    g.call("/menus/" + a, "patch", dict(title="Changed"))
    assert service.cache.exists(key)
    g.publish()
    assert not service.cache.exists(key)
    assert g.public()[0]["title"] == "Changed"


@pytest.mark.parametrize("role", ["VIEWER", "EDITOR", "delegated"])
def test_rbac(g, role):
    if role == "delegated":
        s.put("ROLE", role, dict(role=role, permissions=auth.permissions), True)
    auth.add_user(role, role, password)
    c = signin(role)
    a = g.add()
    for verb, path, data in [
        ("post", "/publish", None),
        ("delete", "/" + a, None),
        ("patch", "/" + a, {"title": "bad"}),
        ("post", "/" + a + "/move", {}),
        ("patch", "/reorder", {"menu_id": a}),
        ("post", "", dict(title="A", slug="a", path="/")),
        ("post", "/versions/1/rollback", None),
    ]:
        g.call("/menus" + path, verb, data, 403, c)
    assert c.get(prefix + "/menus/tree").status_code == 200
    if role != "delegated":
        assert c.get(prefix + "/admin/audit-logs").status_code == 403
    assert (
        c.post(
            prefix + "/roles", json={"role": "blocked", "permissions": []}
        ).status_code
        == 403
    )
    assert g.menu(a)["title"] == "Root"


def test_anonymous(g):
    g.add()
    for path, method, status in [
        ("/menus/tree", "get", 401),
        ("/menus/publish", "post", 401),
        ("/events?draft=true", "get", 401),
    ]:
        assert (
            TestClient(app)
            .request(method, prefix + path, headers={"If-Match": "1"})
            .status_code
            == status
        )


def test_queries(g, monkeypatch):
    a = g.add()
    g.add("B", a)
    g.publish()
    calls = []
    original = s.db.query

    def spy(**kw):
        calls.append(kw)
        return original(**kw)

    monkeypatch.setattr(s.db, "query", spy)
    monkeypatch.setattr(s.db, "scan", lambda **kw: pytest.fail("scan"))
    g.public()
    g.call("/menus/" + a + "/children")
    assert len(calls) == 2 and "begins_with" in calls[-1]["KeyConditionExpression"]


def test_race(g):
    a = g.add()
    services = [service.MenuService(g.name) for _ in range(2)]

    def edit(i):
        try:
            return (
                services[i]
                .commit(1, auth.profile("admin"), "update", a, {"title": "v" + str(i)})
                .revision
            )
        except HTTPException as e:
            return e.status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(edit, [0, 1])) == [2, 409]
    assert len(g.call("/admin/audit-logs")) == 2


def test_drafts(g):
    a = g.add()
    assert not g.public()
    g.publish()
    g.call("/menus/" + a, "patch", dict(title="Draft"))
    assert g.public()[0]["title"] == "Root"


def test_rollback(g):
    a = g.add()
    g.add("B", a)
    version = g.publish()
    first = g.public()
    g.call("/menus/" + a, "patch", dict(title="Changed"))
    g.publish()
    g.call(f"/menus/versions/{version}/rollback", "post")
    assert first == g.public()
    assert (
        g.call("/menus/tree")["items"] == g.call(f"/menus/versions/{version}")["items"]
    )
    assert len(g.call("/menus/versions")) == 3


def test_empty(g):
    assert g.public() == g.call("/menus/tree")["items"] == []


def test_rotation():
    c = signin()
    old = c.cookies.get("refresh")
    assert c.post(prefix + "/auth/refresh").status_code == 200
    assert (
        TestClient(app)
        .post(prefix + "/auth/refresh", headers={"cookie": "refresh=" + old})
        .status_code
        == 401
    )
    c.post(prefix + "/auth/logout")
    assert c.get(prefix + "/auth/me").status_code == 401


def test_role_assignment(g):
    c = signin("reader")
    try:
        assert (
            g.c.post(
                prefix + "/roles",
                json=dict(role="limited", permissions=["menu.read", "menu.update"]),
            ).status_code
            == 201
        )
        assert (
            g.c.put(
                prefix + "/users/reader", json=dict(username="reader", role="limited")
            ).status_code
            == 200
        )
        a = g.add()
        b = g.add("B")
        g.call("/menus/" + a, "patch", dict(parent_id=b), 403, c)
        g.call("/menus/" + a, "patch", dict(display_order=2), 403, c)
    finally:
        g.c.put(
            prefix + "/users/reader",
            json=dict(username="reader", role="VIEWER", version=1),
        )


@pytest.mark.parametrize(
    "path", ["javascript:foo", "//example.org", "/\\example.com", "https://bad", "/a b"]
)
def test_path(g, path):
    g.call("/menus", "post", dict(title="A", slug="a", path=path), 422)


def test_incomplete(g, monkeypatch):
    a = g.add()
    g.publish()

    def stop(*args):
        raise HTTPException(503, "Injected")

    monkeypatch.setattr(s, "atomic", stop)
    g.call("/menus/" + a, "patch", dict(title="Lost"), 503)
    assert (
        g.public()[0]["title"] == g.call("/menus/tree")["items"][0]["title"] == "Root"
    )


def test_duplicates():
    with pytest.raises(HTTPException):
        tree.validate_menu_hierarchy([dict(menu_id="a", parent_id=None)] * 2, 5)


@pytest.fixture
def server():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    processes = []

    def start():
        p = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "main:app",
                "--port",
                str(port),
                "--log-level",
                "warning",
            ]
        )
        processes.append(p)
        for _ in range(60):
            try:
                if httpx.get(url + "/health", trust_env=False).status_code == 200:
                    return url + prefix
            except httpx.ConnectError:
                time.sleep(0.1)
        pytest.fail("startup")

    yield start, processes
    for p in processes:
        if p.poll() is None:
            p.terminate()
            p.wait()


def test_sse(g, server):
    url = server[0]()
    with httpx.stream(
        "GET", url + "/events?group=" + g.name, trust_env=False, timeout=8
    ) as r:
        lines = (x for x in r.iter_lines() if x.startswith("data:"))
        assert next(lines) == 'data: {"version": 0}'
        g.add()
        g.publish()
        assert next(lines) == 'data: {"version": 2}'


def test_restart(g, server):
    start, procs = server
    url = start()
    g.add()
    g.publish()

    def read():
        return httpx.get(url + "/public/tree?group=" + g.name, trust_env=False).json()[
            "items"
        ]

    first = read()
    procs[0].terminate()
    procs[0].wait()
    service.cache.delete(service.cachekey(service.MenuService(g.name).head["live"]))
    start()
    assert first == read() and first[0]["title"] == "Root"


def test_reorder_omitted_parent(g):
    a = g.add()
    g.add("B", a)
    c = g.add("C", a)
    g.call("/menus/reorder", "patch", dict(menu_id=c, display_order=1))
    assert g.menu(c)["parent_id"] == a


def test_public_fields(g):
    g.add()
    g.publish()
    assert not {"created_by", "updated_by", "tenant_id"} & set(g.public()[0])


def test_stale_grant(g):
    url = prefix + "/roles/CUSTOM_ROLE/permissions"
    body = dict(permissions=["menu.read"])
    assert g.c.put(url, json=body).status_code == 200
    assert g.c.put(url, json=body).status_code == 409


def test_partial_put_safe(g):
    a = g.add()
    b = g.add("B", a)
    g.call("/menus/" + b, "put", dict(title="B", slug="b", path="/b"), 422)
    assert g.menu(b)["parent_id"] == a


def test_cache_unavailable(g, monkeypatch):
    g.add()
    g.publish()

    def fail(*args):
        raise service.redis.ConnectionError("offline")

    monkeypatch.setattr(service.cache, "get", fail)
    assert g.public()[0]["title"] == "Root"


def test_audit_cursor(g):
    g.add()
    g.publish()
    url = prefix + "/admin/audit-logs"
    params = dict(group=g.name, limit=1)
    page = g.c.get(url, params=params).json()
    assert len(page) == 1 and page[0]["revision"] == 2
    assert (
        g.c.get(url, params=params | {"after": page[0]["cursor"]}).json()[0]["revision"]
        == 1
    )
    assert g.c.get(url, params=params | {"after": "HEAD"}).status_code == 422


def test_isolation(g, monkeypatch):
    g.add()
    g.publish()
    g.public()
    monkeypatch.setattr(s, "tenant", "different")
    assert g.public() == []


def test_multiple_batches(g):
    root = g.add()
    row = g.menu(root)
    rows = [row | {"menu_id": s.uid(), "display_order": i + 1} for i in range(51)]
    snap = s.stage("G#" + g.name, rows)
    assert s.query(snap) == rows


def test_bad_origin_and_missing_revision(g):
    assert (
        g.c.post(
            prefix + "/menus/publish",
            headers={"Origin": "https://untrusted.invalid", "If-Match": "0"},
        ).status_code
        == 403
    )
    assert g.c.post(prefix + "/menus/publish").status_code == 422


def test_disable_branch(g):
    a = g.add()
    g.add("B", a)
    g.publish()
    g.call("/menus/" + a, "patch", dict(is_active=False))
    g.publish()
    assert not g.public()
    assert len(g.call("/menus")) == 2


def test_external(g):
    for url in [
        "http://example.org",
        "https://person@example.org",
        "javascript:alert(1)",
    ]:
        g.call(
            "/menus",
            "post",
            dict(title="A", slug="a", path=url, menu_type="external"),
            422,
        )
    g.call(
        "/menus",
        "post",
        dict(title="A", slug="a", path="https://example.org", menu_type="external"),
        201,
    )


def test_filtered_tree_and_flat_list_agree(g):
    hidden = g.add("Restricted", required_permissions=["menu.publish"])
    g.add("Child", hidden)
    g.add("Last")
    g.add("First", display_order=1)
    g.publish()
    reader = signin("reader")
    flat = reader.get(prefix + "/menus", params={"group": g.name, "active": True})
    assert [r["title"] for r in flat.json()] == ["First", "Last"]
    assert [r["title"] for r in g.public()] == ["First", "Last"]
    assert len(g.call("/menus/tree")["items"]) == 3


def test_admin_can_edit(g):
    auth.add_user("manager", "ADMIN", password)
    a = g.add()
    g.call("/menus/" + a, "patch", {"title": "Changed"}, client=signin("manager"))
    assert g.menu(a)["title"] == "Changed"


def test_password_change_revokes_all_sessions():
    name = "password_test"
    auth.add_user(name, "ADMIN", password)
    first, second = signin(name), signin(name)
    url = prefix + "/auth/change-password"
    new = uuid.uuid4().hex[:8]
    body = dict(current_password=password, new_password=new, confirm_password=new)
    assert TestClient(app).post(url, json=body).status_code == 401
    for changes, status in [
        (dict(current_password=uuid.uuid4().hex), 403),
        (dict(new_password=new[:7], confirm_password=new[:7]), 422),
        (dict(confirm_password=password), 422),
        (dict(new_password=password, confirm_password=password), 422),
    ]:
        assert first.post(url, json=body | changes).status_code == status
    assert first.post(url, json=body).status_code == 200
    assert not first.cookies
    assert second.get(prefix + "/auth/me").status_code == 401
    assert second.post(prefix + "/auth/refresh").status_code == 401
    for value, status in [(password, 401), (new, 200)]:
        assert (
            first.post(
                prefix + "/auth/login", json=dict(username=name, password=value)
            ).status_code
            == status
        )
    assert first.get(prefix + "/auth/me").status_code == 200
    assert first.post(prefix + "/auth/refresh").status_code == 200


def test_stale_cookie_only_gets_public_links(g):
    g.add("Public")
    g.add("Private", required_permissions=["menu.read"])
    g.publish()
    visitor = TestClient(app)
    visitor.cookies.set("access", "expired")
    public = g.call("/public/tree", client=visitor)
    assert [r["title"] for r in public["items"]] == ["Public"]
    g.call("/menus/tree", client=visitor, status=401)
    assert visitor.get(prefix + "/events?draft=true").status_code == 401
