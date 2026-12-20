import getpass
import os
import sys
import time
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from . import store as s

router = APIRouter()
secret = os.environ["JWT_SECRET"]
if len(secret) < 32:
    raise RuntimeError("JWT_SECRET must have at least 32 random characters")
ph = PasswordHasher()
dummy = ph.hash(s.uid())
permissions = [
    "menu." + x
    for x in [
        "read",
        "create",
        "update",
        "delete",
        "move",
        "reorder",
        "publish",
        "rollback",
    ]
] + ["role.manage", "permission.manage", "audit.read"]
defaults = {
    "SUPER_ADMIN": permissions,
    "ADMIN": permissions[:8] + ["audit.read"],
    "EDITOR": permissions[:6],
    "VIEWER": ["menu.read"],
    "CUSTOM_ROLE": [],
}
Name = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Login(BaseModel):
    username: Name
    password: str = Field(min_length=1, max_length=256)


class Person(Model):
    version: int = Field(default=0, ge=0)
    username: Name
    role: Name


class Profile(Person):
    permissions: list[str]


class Grant(Model):
    version: int = Field(default=0, ge=0)
    permissions: list[str]


class Role(Grant):
    role: Name


def add_user(name, role, password):
    Person(username=name, role=role)
    if not 8 <= len(password) <= 256 or not s.get("ROLE", role):
        raise ValueError("Invalid role or password length (8–256)")
    s.put("USER", name, dict(username=name, role=role, hash=ph.hash(password)), True)


def init():
    s.setup()
    for role, values in defaults.items():
        if not s.get("ROLE", role):
            s.put("ROLE", role, dict(role=role, permissions=values), True)
    name = os.getenv("ADMIN_USER", "admin")
    if not s.get("USER", name):
        add_user(
            name,
            "SUPER_ADMIN",
            os.getenv("ADMIN_PASSWORD") or getpass.getpass("Admin password: "),
        )


def unauthorized():
    raise HTTPException(401, "Sign in required")


def issue(response, name, sid, nonce, password_id):
    now = int(time.time())
    for kind, seconds in [("access", 900), ("refresh", 604800)]:
        token = jwt.encode(
            dict(
                sub=name,
                sid=sid,
                nonce=nonce,
                password_id=password_id,
                kind=kind,
                iat=now,
                exp=now + seconds,
                iss=s.tenant,
            ),
            secret,
            algorithm="HS256",
        )
        response.set_cookie(
            kind,
            token,
            max_age=seconds,
            httponly=True,
            secure=not s.local,
            samesite="strict",
            path="/api/v1" if kind == "access" else "/api/v1/auth",
        )
    return profile(name, password_id)


def profile(name, password_id=None):
    user = s.get("USER", name)
    if not user or user.get("password_id") != password_id:
        unauthorized()
    role = s.get("ROLE", user["role"])
    if not role:
        unauthorized()
    return Profile(
        username=name,
        role=user["role"],
        permissions=role["permissions"],
        version=user.get("version", 0),
    )


def claims(request, kind="access"):
    try:
        data = jwt.decode(
            request.cookies.get(kind, ""),
            secret,
            algorithms=["HS256"],
            issuer=s.tenant,
            options={"require": ["exp", "sub", "sid", "kind", "nonce"]},
        )
    except jwt.InvalidTokenError:
        unauthorized()
    if (
        data["kind"] != kind
        or s.get("SESSION", data["sid"]).get("nonce") != data["nonce"]
    ):
        unauthorized()
    return data


def current(request: Request):
    data = claims(request)
    return profile(data["sub"], data.get("password_id"))


def optional(request: Request):
    if not request.cookies.get("access"):
        return None
    try:
        return current(request)
    except HTTPException as exc:
        if exc.status_code != 401:
            raise
        # Public routes still serve the anonymous view after session expiry.
        return None


def require(*perms):
    def check(request: Request, user: Profile = Depends(current)):
        # Existing editor and custom roles may still carry write grants.
        if request.method != "GET" and user.role not in {"ADMIN", "SUPER_ADMIN"}:
            raise HTTPException(403, "Administrator access required")
        if not set(perms) <= set(user.permissions):
            raise HTTPException(403, "Permission denied")
        return user

    return Depends(check)


def limit_attempts(request):
    bucket = f"{request.client.host}#{int(time.time()) // 60}"
    if int(s.increment("LIMIT", bucket, 120)) > 30:
        raise HTTPException(429, "Try again in one minute")


@router.post("/auth/login")
def login(body: Login, response: Response, request: Request) -> Profile:
    limit_attempts(request)
    user = s.get("USER", body.username)
    try:
        ph.verify(user.get("hash", dummy), body.password)
    except VerifyMismatchError:
        raise HTTPException(401, "Incorrect username or password")
    if not user:
        unauthorized()
    sid, nonce = s.uid(), s.uid()
    s.put("SESSION", sid, dict(nonce=nonce, ttl=int(time.time()) + 604800), True)
    return issue(response, body.username, sid, nonce, user.get("password_id"))


@router.post("/auth/refresh")
def refresh(request: Request, response: Response) -> Profile:
    data = claims(request, "refresh")
    nonce = s.uid()
    try:
        s.db.update_item(
            TableName=s.table,
            Key=s.key("SESSION", data["sid"]),
            UpdateExpression="SET nonce=:new,#t=:ttl",
            ConditionExpression="nonce=:old",
            ExpressionAttributeNames={"#t": "ttl"},
            ExpressionAttributeValues=s.encode(
                {
                    ":new": nonce,
                    ":old": data["nonce"],
                    ":ttl": int(time.time()) + 604800,
                }
            ),
        )
    except s.db.exceptions.ConditionalCheckFailedException:
        unauthorized()
    return issue(response, data["sub"], data["sid"], nonce, data.get("password_id"))


@router.post("/auth/logout")
def logout(request: Request, response: Response) -> bool:
    for kind, path in [("access", "/api/v1"), ("refresh", "/api/v1/auth")]:
        try:
            s.db.delete_item(
                TableName=s.table, Key=s.key("SESSION", claims(request, kind)["sid"])
            )
        except HTTPException:
            pass
        response.delete_cookie(kind, path=path)
    return True


@router.get("/auth/me")
def me(user=Depends(current)) -> Profile:
    return user


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)
    confirm_password: str = Field(min_length=8, max_length=256)


def replace_password(row, password):
    if not 8 <= len(password) <= 256:
        raise ValueError("Password must be 8 to 256 characters")
    checked_update(
        "USER",
        row["username"],
        row | {"hash": ph.hash(password), "password_id": s.uid()},
        int(row.get("version", 0)),
    )


@router.post("/auth/change-password")
def change_password(
    body: PasswordChange, request: Request, response: Response, user=Depends(current)
) -> bool:
    limit_attempts(request)
    if body.new_password != body.confirm_password:
        raise HTTPException(422, "New passwords do not match")
    if body.new_password == body.current_password:
        raise HTTPException(422, "Choose a different password")
    row = s.get("USER", user.username)
    try:
        ph.verify(row["hash"], body.current_password)
    except VerifyMismatchError:
        raise HTTPException(403, "Current password is incorrect")
    replace_password(row, body.new_password)
    return logout(request, response)


@router.get("/permissions")
def catalogue(user=Depends(current)) -> list[str]:
    return permissions


@router.get("/roles")
def roles(user=require("role.manage")) -> list[Role]:
    return s.query("ROLE")


@router.get("/roles/{role_id}/permissions")
def role_details(role_id: Name, user=require("role.manage")) -> Role:
    row = s.get("ROLE", role_id)
    if not row:
        raise HTTPException(404, "Role missing")
    return row


def checked_update(partition, key, row, version):
    row = row | {"version": version + 1}
    s.atomic(
        [
            s.write(
                partition,
                key,
                row,
                ConditionExpression="attribute_exists(pk) AND (#v=:v OR (attribute_not_exists(#v) AND :v=:zero))",
                ExpressionAttributeNames={"#v": "version"},
                ExpressionAttributeValues=s.encode({":v": version, ":zero": 0}),
            )
        ]
    )
    return row


def save_role(role, values, new, version=0):
    if role == "SUPER_ADMIN" or set(values) - set(permissions):
        raise HTTPException(422, "Protected role or unknown permission")
    if not new and not s.get("ROLE", role):
        raise HTTPException(404, "Role missing")
    row = dict(role=role, permissions=sorted(set(values)))
    if not new:
        return checked_update("ROLE", role, row, version)
    s.put("ROLE", role, row, new)
    return row


@router.post("/roles", status_code=201)
def create(body: Role, user=require("role.manage", "permission.manage")) -> Role:
    return save_role(body.role, body.permissions, True)


@router.put("/roles/{role_id}")
@router.put("/roles/{role_id}/permissions")
def update(
    role_id: Name, body: Grant, user=require("role.manage", "permission.manage")
) -> Role:
    return save_role(role_id, body.permissions, False, body.version)


@router.get("/users")
def users(user=require("role.manage")) -> list[Person]:
    return [
        Person(username=u["username"], role=u["role"], version=u.get("version", 0))
        for u in s.query("USER")
    ]


@router.put("/users/{username}")
def assign(
    username: Name, body: Person, user=require("role.manage", "permission.manage")
) -> Person:
    row = s.get("USER", username)
    if not row or not s.get("ROLE", body.role) or username != body.username:
        raise HTTPException(422, "Invalid user or role")
    if "SUPER_ADMIN" in [row["role"], body.role] or username == user.username:
        raise HTTPException(403, "Protected user")
    checked_update("USER", username, row | {"role": body.role}, body.version)
    return body.model_copy(update={"version": body.version + 1})


if __name__ == "__main__":
    if len(sys.argv) == 3:
        add_user(*sys.argv[1:], getpass.getpass("Password: "))
    else:
        init()
