import json
import logging
import os

import redis
from fastapi import HTTPException

from . import store as s
from . import tree as t
from .auth import Model

depth = int(os.getenv("MAX_DEPTH", 64))
if not 1 <= depth <= 100:
    raise RuntimeError("MAX_DEPTH must be 1..100")
cache = (
    redis.Redis.from_url(
        os.environ["REDIS_URL"],
        socket_timeout=0.5,
        socket_connect_timeout=0.5,
        decode_responses=True,
    )
    if os.getenv("REDIS_URL")
    else None
)


def cached(method, *args):
    if cache:
        try:
            return getattr(cache, method)(*args)
        except redis.RedisError:
            logging.warning("Redis unavailable", exc_info=True)


def cachekey(snapshot):
    return f"{s.table}:{s.tenant}:{snapshot}"


class Event(Model):
    cursor: str
    action: str
    actor: str
    revision: int
    created_at: str
    menu_id: str | None = None
    source: int | None = None


class Result(Model):
    revision: int
    published: int
    menu_id: str | None = None


class MenuService:
    def __init__(self, group):
        self.group = group
        self.pk = "G#" + group
        self.head = s.get(self.pk, "HEAD") or dict(
            revision=0, published=0, draft="", live=""
        )
        self.rev = int(self.head["revision"])

    def rows(self, snapshot=None):
        snap = self.head["draft"] if snapshot is None else snapshot
        return s.query(snap) if snap else []

    def public(self, user):
        snap = self.head["live"]
        if not snap:
            return []
        key = cachekey(snap)
        raw = cached("get", key)
        if raw:
            rows = json.loads(raw)
        else:
            rows = self.rows(snap)
            cached("setex", key, 300, json.dumps(rows, default=int))
        return t.filter_menu_by_permissions(rows, user.permissions if user else [])

    def history(self, version):
        event = s.get(self.pk, f"V#{version:020d}")
        if not event:
            raise HTTPException(404, "Release missing")
        return event

    def commit(
        self, expected, user, action, id=None, data=None, mode=None, source=None
    ):
        if self.rev != expected:
            raise HTTPException(409, "Revision conflict. Reload and retry.")
        rev = expected + 1
        stamp = s.now()
        head = self.head | dict(revision=rev)
        if action in ("rollback", "publish"):
            if source is not None:
                head["draft"] = self.history(source)["snapshot"]
            head.update(live=head["draft"], published=rev)
        else:
            rows = self.rows()
            old = {r["menu_id"]: r.copy() for r in rows}
            if action == "create":
                id = s.uid()
                item = dict(
                    menu_id=id,
                    tenant_id=s.tenant,
                    menu_group=self.group,
                    created_at=stamp,
                    created_by=user.username,
                    **data,
                )
                rows.append(item)
                t.move_menu(rows, item, data["parent_id"], data["display_order"])
            else:
                item = t.find(rows, id)
                if action == "delete":
                    t.delete_menu_tree(rows, item, mode)
                else:
                    values = t.Input.model_validate(
                        {k: item[k] for k in t.Input.model_fields} | data
                    ).model_dump()
                    parent, order = values.pop("parent_id"), values.pop("display_order")
                    moving = parent != item["parent_id"]
                    if moving and "menu.move" not in user.permissions:
                        raise HTTPException(403, "Move denied")
                    if (
                        order != item["display_order"] or action == "reorder"
                    ) and "menu.reorder" not in user.permissions:
                        raise HTTPException(403, "Reorder denied")
                    item.update(values)
                    if moving:
                        t.move_menu(rows, item, parent, order)
                    else:
                        t.reorder_menu(rows, item, order)
            t.validate_menu_hierarchy(rows, depth)
            for row in rows:
                if old.get(row["menu_id"]) != row:
                    row.update(version=rev, updated_at=stamp, updated_by=user.username)
                    t.Node.model_validate(row)
            head["draft"] = s.stage(self.pk, rows)
        event = dict(
            actor=user.username,
            action=action,
            created_at=stamp,
            revision=rev,
            menu_id=id,
            source=source,
            cursor="A#" + stamp + "#" + s.uid(),
        )
        ops = [
            s.write(
                self.pk,
                "HEAD",
                head,
                ConditionExpression="revision=:r"
                if expected
                else "attribute_not_exists(pk)",
                **(
                    {"ExpressionAttributeValues": s.encode({":r": expected})}
                    if expected
                    else {}
                ),
            ),
            s.write(self.pk, event["cursor"], event),
            s.write("GROUP", self.group, dict(name=self.group)),
        ]
        if head["published"] == rev:
            cursor = f"V#{rev:020d}"
            ops.append(
                s.write(
                    self.pk, cursor, event | dict(cursor=cursor, snapshot=head["live"])
                )
            )
        s.atomic(ops)
        if head["published"] == rev and self.head["live"]:
            cached("delete", cachekey(self.head["live"]))
        return Result(revision=rev, published=int(head["published"]), menu_id=id)
