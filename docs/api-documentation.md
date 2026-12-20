# API reference

See [interactive OpenAPI](http://127.0.0.1:8010/docs) and [machine-readable schemas](openapi.json) for request fields, response types and validators. All paths below use /api/v1 except GET /health. For browser requests use the same origin as the UI. All menu routes accept ?group=main-navigation. Group names, usernames and roles use 1–64 ASCII letters, digits, underscores or hyphens. Use UUIDv4 menu IDs.

| Method | Path | Access or behavior |
|---|---|---|
| POST | /auth/login | username and password, returns profile and sets HttpOnly cookies |
| POST | /auth/refresh | rotate refresh token and access token |
| POST | /auth/change-password | Signed-in account only. Supply current_password, new_password and confirm_password. Requires 8 to 256 characters and revokes all sessions on success |
| POST | /auth/logout | revoke session and clear cookies |
| GET | /auth/me, /permissions | signed-in profile or permission catalogue |
| GET | /public/tree | anonymous or signed-in filtered published navigation |
| GET | /menus, /menus/tree | menu.read, flat draft or recursive draft. active=true on flat list applies visibility |
| GET | /menus/{menu_id} | menu.read, single node |
| GET | /menus/{menu_id}/children, /menus/{menu_id}/ancestors, /menus/{menu_id}/descendants | menu.read, ordered flat lists |
| POST | /menus | menu.create, create node, 201 |
| PUT, PATCH | /menus/{menu_id} | menu.update, replace or partially edit. Replacement requires explicit position and parent |
| DELETE | /menus/{menu_id} | menu.delete, mode=reject (default), promote or recursive |
| POST | /menus/{menu_id}/move | menu.move, parent_id and display_order |
| PATCH | /menus/reorder | menu.reorder, menu_id, display_order and optional parent_id |
| POST | /menus/publish | menu.publish, publish current draft |
| GET | /menus/versions, /menus/versions/{version_id} | menu.read, history or exact release |
| POST | /menus/versions/{version_id}/rollback | menu.rollback, restore draft and publish as new revision |
| GET | /roles, /roles/{role_id}/permissions, /users | role.manage |
| POST | /roles | role.manage + permission.manage, role and permissions array |
| PUT | /roles/{role_id}, /roles/{role_id}/permissions | same two grants. Supply permissions array and latest role version |
| PUT | /users/{username} | same two grants. Supply username, role and latest user version |
| GET | /admin/dashboard | menu.read, counts, groups, revision and depth |
| GET | /admin/audit-logs | audit.read, group history |
| GET | /events | text/event-stream, public published version or ?draft=true with menu.read |

Menu, role and assignment writes require ADMIN or SUPER_ADMIN in addition to the listed permissions. Pass the numeric revision from GET /menus/tree in the If-Match header on every menu write, including publish and rollback. New groups start at 0. Ordering is one-based. Changes to parent or position also check move or reorder rights. Send explicit null to move to the root. Versions and audit lists accept limit 1–100 (default 50) and after set to the last cursor, URL-encoded. Events carry an id and JSON version. A reconnect delivers the current head.

## Example using native Python requests via httpx

Execute from the root using the developer virtual environment with Docker running. This creates a real draft in an example group. Use a fresh group on repeat.

```python
from dotenv import dotenv_values
import httpx
env = dotenv_values(".env")
with httpx.Client(base_url="http://127.0.0.1:8080/api/v1/", params={"group":"example"}) as c:
    c.post("auth/login", json={"username":env["ADMIN_USER"], "password":env["ADMIN_PASSWORD"]}).raise_for_status()
    revision = c.get("menus/tree").raise_for_status().json()["revision"]
    response = c.post("menus", headers={"If-Match":str(revision)},
                      json={"title":"Example","slug":"example","path":"/example"})
    print(response.raise_for_status().json())
    c.post("auth/logout").raise_for_status()
```

Example first response

```json
{"revision":1,"published":0,"menu_id":"1f6bcaaa-aa96-4efc-9065-c3d97667644c"}
```

For a nested create include parent_id with the returned UUID. Publish using POST /menus/publish with the next If-Match value. Before publication GET /public/tree returns `{"revision":0,"published":0,"items":[]}` for a new group.

Error responses contain detail. 401 requires sign-in, 403 denies access, 404 means missing resource, 409 means conflict or unsafe deletion, 422 means validation failed, 429 throttles login, 503 indicates incomplete staging. Reload before retrying conflicts. For ambiguous network errors check the latest revision and audit history before retrying.
