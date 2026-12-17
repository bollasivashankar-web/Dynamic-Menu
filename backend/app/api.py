import asyncio
import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from . import store as s
from . import tree as t
from .auth import Model, Name, current, optional, require
from .service import Event, MenuService, Result, depth

router = APIRouter()


def service(group: Name = "main-navigation"):
    return MenuService(group)


Svc = Annotated[MenuService, Depends(service)]
Rev = Annotated[int, Header(alias="If-Match", ge=0)]
read = require("menu.read")


class Tree(Model):
    revision: int
    published: int
    items: list[t.Branch]


class PublicTree(Tree):
    items: list[t.PublicBranch]


class Dashboard(Model):
    revision: int
    published: int
    count: int
    active: int
    groups: list[str]
    max_depth: int


@router.get("/admin/dashboard")
def dashboard(m: Svc, u=read) -> Dashboard:
    rows = m.rows()
    return Dashboard(
        revision=m.rev,
        published=m.head["published"],
        count=len(rows),
        active=sum(x["is_active"] for x in rows),
        groups=[x["name"] for x in s.query("GROUP")],
        max_depth=depth,
    )


@router.get("/menus")
def menus(m: Svc, active: bool = False, u=read) -> list[t.Node]:
    rows = m.rows()
    return t.filter_menu_by_permissions(rows, u.permissions) if active else rows


@router.get("/menus/tree")
def draft(m: Svc, u=read) -> Tree:
    return Tree(
        revision=m.rev, published=m.head["published"], items=t.build_menu_tree(m.rows())
    )


@router.get("/public/tree")
def public(m: Svc, u=Depends(optional)) -> PublicTree:
    rev = m.head["published"]
    return PublicTree(revision=rev, published=rev, items=t.build_menu_tree(m.public(u)))


@router.post("/menus", status_code=201)
def create(m: Svc, r: Rev, body: t.Input, u=require("menu.create")) -> Result:
    return m.commit(r, u, "create", data=body.model_dump())


@router.patch("/menus/reorder")
def reorder(m: Svc, r: Rev, body: t.Reorder, u=require("menu.reorder")) -> Result:
    return m.commit(
        r,
        u,
        "reorder",
        body.menu_id,
        body.model_dump(exclude={"menu_id"}, exclude_unset=True),
    )


@router.post("/menus/publish")
def publish(m: Svc, r: Rev, u=require("menu.publish")) -> Result:
    return m.commit(r, u, "publish")


def events(m, prefix, limit, after):
    if after and (not after.startswith(prefix) or len(after) > 100):
        raise HTTPException(422, "Invalid cursor")
    return [
        {k: v for k, v in x.items() if k != "snapshot"}
        for x in s.query(m.pk, prefix, limit, after)
    ]


Limit = Annotated[int, Query(ge=1, le=100)]


@router.get("/admin/audit-logs")
def audit(
    m: Svc, limit: Limit = 50, after: str | None = None, u=require("audit.read")
) -> list[Event]:
    return events(m, "A#", limit, after)


@router.get("/menus/versions")
def history(m: Svc, limit: Limit = 50, after: str | None = None, u=read) -> list[Event]:
    return events(m, "V#", limit, after)


@router.get("/menus/versions/{version_id}")
def release(m: Svc, version_id: int, u=read) -> Tree:
    return Tree(
        revision=version_id,
        published=version_id,
        items=t.build_menu_tree(m.rows(m.history(version_id)["snapshot"])),
    )


@router.post("/menus/versions/{version_id}/rollback")
def rollback(m: Svc, r: Rev, version_id: int, u=require("menu.rollback")) -> Result:
    return m.commit(r, u, "rollback", source=version_id)


@router.get("/menus/{menu_id}")
def get(m: Svc, menu_id: t.Id, u=read) -> t.Node:
    return t.find(m.rows(), menu_id)


@router.get("/menus/{menu_id}/children")
def children(m: Svc, menu_id: t.Id, u=read) -> list[t.Node]:
    if not m.head["draft"]:
        return []
    return s.query(m.head["draft"], "P#" + menu_id + "#")


@router.get("/menus/{menu_id}/ancestors")
def ancestors(m: Svc, menu_id: t.Id, u=read) -> list[t.Node]:
    rows = m.rows()
    t.find(rows, menu_id)
    return t.get_menu_ancestors(rows, menu_id)


@router.get("/menus/{menu_id}/descendants")
def descendants(m: Svc, menu_id: t.Id, u=read) -> list[t.Node]:
    rows = m.rows()
    t.find(rows, menu_id)
    return t.get_menu_descendants(rows, menu_id)


@router.put("/menus/{menu_id}")
def replace(
    m: Svc, r: Rev, menu_id: t.Id, body: t.Replacement, u=require("menu.update")
) -> Result:
    return m.commit(r, u, "update", menu_id, body.model_dump())


@router.patch("/menus/{menu_id}")
def patch(
    m: Svc, r: Rev, menu_id: t.Id, body: t.Patch, u=require("menu.update")
) -> Result:
    return m.commit(r, u, "update", menu_id, body.model_dump(exclude_unset=True))


@router.post("/menus/{menu_id}/move")
def move(
    m: Svc, r: Rev, menu_id: t.Id, body: t.Position, u=require("menu.move")
) -> Result:
    return m.commit(r, u, "move", menu_id, body.model_dump())


@router.delete("/menus/{menu_id}")
def delete(
    m: Svc,
    r: Rev,
    menu_id: t.Id,
    mode: Literal["reject", "promote", "recursive"] = "reject",
    u=require("menu.delete"),
) -> Result:
    return m.commit(r, u, "delete", menu_id, mode=mode)


@router.get("/events")
async def stream(
    request: Request,
    group: Name = "main-navigation",
    draft: bool = False,
    u=Depends(optional),
):
    def check():
        if draft:
            require_user(request)
        head = MenuService(group).head
        return int(head["revision" if draft else "published"])

    await run_in_threadpool(check)

    async def generate():
        last = None
        while not await request.is_disconnected():
            try:
                version = await run_in_threadpool(check)
            except HTTPException:
                return
            if version != last:
                yield f"id: {version}\ndata: {json.dumps({'version': version})}\n\n"
                last = version
            else:
                yield ": heartbeat\n\n"
            await asyncio.sleep(2)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-store"},
    )


def require_user(request):

    if "menu.read" not in current(request).permissions:
        raise HTTPException(403, "Permission denied")
