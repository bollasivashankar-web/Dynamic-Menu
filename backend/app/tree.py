from collections import defaultdict
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import HTTPException
from pydantic import Field, HttpUrl, TypeAdapter, create_model, model_validator

from .auth import Model, permissions

Id = Annotated[
    str,
    Field(
        pattern="^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"
    ),
]
Order = Annotated[int, Field(ge=1, le=999999999)]


class Position(Model):
    parent_id: Id | None = None
    display_order: Order = 999999999


class Reorder(Position):
    display_order: Order = Field(...)
    menu_id: Id


class Input(Position):
    title: str = Field(min_length=1, max_length=100)
    slug: str = Field(pattern="^[a-z0-9_-]{1,100}$")
    path: str = Field(min_length=1, max_length=2048)
    icon: str = Field(default="", pattern="^[a-zA-Z0-9-]{0,50}$")
    menu_type: Literal["internal", "external"] = "internal"
    target: Literal["_self", "_blank"] = "_self"
    description: str = Field(default="", max_length=5000)
    is_active: bool = True
    is_visible: bool = True
    required_permissions: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_values(self):
        if set(self.required_permissions) - set(permissions):
            raise ValueError("Unknown permission")
        if chr(92) in self.path or any(ord(c) < 33 for c in self.path):
            raise ValueError("Invalid URL")
        if self.menu_type == "internal":
            if not self.path.startswith("/") or self.path.startswith("//"):
                raise ValueError("Expected local path")
        else:
            url = TypeAdapter(HttpUrl).validate_python(self.path)
            if (
                url.scheme != "https"
                or url.username
                or url.password
                or not urlsplit(self.path).hostname
            ):
                raise ValueError("Expected HTTPS URL without credentials")
        return self


Patch = create_model(
    "Patch",
    __base__=Model,
    **{k: (f.annotation | None, None) for k, f in Input.model_fields.items()},
)


class Replacement(Input):
    parent_id: Id | None = Field(...)
    display_order: Order = Field(...)


class PublicBranch(Input):
    model_config = {"extra": "ignore"}
    menu_id: Id
    children: list["PublicBranch"]


class Node(Input):
    menu_id: Id
    tenant_id: str
    menu_group: str
    created_by: str
    updated_by: str
    created_at: str
    updated_at: str
    version: int


class Branch(Node):
    children: list["Branch"]


def fail(msg):
    raise HTTPException(422, msg)


def index(rows):
    result = {r["menu_id"]: r for r in rows}
    if len(result) != len(rows):
        fail("Duplicate ID")
    return result


def find(rows, id):
    item = index(rows).get(id)
    if not item:
        raise HTTPException(404, "Menu missing")
    return item


def validate_menu_hierarchy(rows, depth):
    nodes = index(rows)
    heights = {None: 0}
    for id in nodes:
        trail = set()
        chain = []
        while id not in heights:
            if id in trail:
                fail("Circular parent")
            if id not in nodes:
                fail("Missing parent")
            trail.add(id)
            chain.append(id)
            id = nodes[id]["parent_id"]
        height = heights[id]
        for child in reversed(chain):
            height += 1
            if height > depth:
                fail("Depth limit exceeded")
            heights[child] = height


def grouped(rows, grants=None):
    groups = defaultdict(list)
    allowed = set(grants) if grants is not None else None
    for row in rows:
        if allowed is not None and not (
            row["is_active"]
            and row["is_visible"]
            and allowed.issuperset(row["required_permissions"])
        ):
            continue
        groups[row["parent_id"]].append(row)
    for siblings in groups.values():
        siblings.sort(key=lambda r: r["display_order"])
    return groups


def get_menu_children(rows, id):
    return grouped(rows)[id]


def get_menu_ancestors(rows, id):
    nodes = index(rows)
    result = []
    while (id := nodes[id]["parent_id"]) is not None:
        result.append(nodes[id])
    return result[::-1]


def get_menu_descendants(rows, id, grants=None):
    groups = grouped(rows, grants)

    def walk(parent):
        for node in groups.get(parent, ()):
            yield node
            yield from walk(node["menu_id"])

    return list(walk(id))


def build_menu_tree(rows, grants=None):
    groups = grouped(rows, grants)

    def walk(parent):
        return [r | {"children": walk(r["menu_id"])} for r in groups.get(parent, ())]

    return walk(None)


def filter_menu_by_permissions(rows, grants):
    return get_menu_descendants(rows, None, grants)


def normalize(siblings):
    for n, row in enumerate(siblings, 1):
        row["display_order"] = n


def move_menu(rows, item, parent, order):
    old = item["parent_id"]
    item["parent_id"] = parent
    groups = grouped([r for r in rows if r is not item])
    groups[parent].insert(order - 1, item)
    if old != parent:
        normalize(groups[old])
    normalize(groups[parent])


def reorder_menu(rows, item, order):
    move_menu(rows, item, item["parent_id"], order)


def delete_menu_tree(rows, item, mode):
    parent = item["parent_id"]
    children = get_menu_children(rows, item["menu_id"])
    if children and mode == "reject":
        raise HTTPException(409, "Select a deletion strategy")
    if mode == "promote":
        siblings = get_menu_children(rows, parent)
        i = siblings.index(item)
        for child in children:
            child["parent_id"] = parent
        normalize(siblings[:i] + children + siblings[i + 1 :])
        rows.remove(item)
    else:
        removed = {
            r["menu_id"] for r in get_menu_descendants(rows, item["menu_id"])
        } | {item["menu_id"]}
        rows[:] = [r for r in rows if r["menu_id"] not in removed]
        normalize(get_menu_children(rows, parent))
