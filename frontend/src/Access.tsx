import { useState } from "react";
import { type Role, type User, useData } from "./api";
type Write = (method: string, path: string, data?: unknown) => void;
function Grants({
  role,
  all,
  write,
}: {
  role: Role;
  all: string[];
  write: Write;
}) {
  return (
    <details className="panel pad">
      <summary>
        {role.role} · {role.permissions.length} permissions
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          write("put", "/roles/" + role.role + "/permissions", {
            version: role.version,
            permissions: new FormData(e.currentTarget).getAll("p"),
          });
        }}
      >
        {all.map((p) => (
          <label key={p}>
            <input
              type="checkbox"
              name="p"
              value={p}
              defaultChecked={role.permissions.includes(p)}
            />{" "}
            {p}
          </label>
        ))}
        <button disabled={role.role === "SUPER_ADMIN"}>Update grants</button>
      </form>
    </details>
  );
}
export function Access({
  all,
  write,
  users,
}: {
  all: string[];
  write: Write;
  users: boolean;
}) {
  const roles = useData<Role[]>("/roles", "");
  const people = useData<User[]>("/users", "", users);
  const [name, set] = useState("");
  if (roles.error || people.error)
    return <p role="alert">Access unavailable</p>;
  if (!roles.data) return <p>Loading…</p>;
  return users ? (
    <section className="panel pad">
      {people.data?.map((u) => (
        <header key={u.username}>
          {u.username}
          <select
            aria-label={"Role for " + u.username}
            value={u.role}
            disabled={u.role === "SUPER_ADMIN"}
            onChange={(e) => {
              if (confirm("Change role for " + u.username + "?"))
                write("put", "/users/" + u.username, {
                  version: u.version,
                  username: u.username,
                  role: e.target.value,
                });
            }}
          >
            {roles.data.map((r) => (
              <option key={r.role}>{r.role}</option>
            ))}
          </select>
        </header>
      ))}
    </section>
  ) : (
    <>
      <form
        className="panel pad flex gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          write("post", "/roles", { role: name, permissions: [] });
          set("");
        }}
      >
        <input
          placeholder="Custom role name"
          required
          pattern={"[A-Za-z0-9_\\-]+"}
          value={name}
          onChange={(e) => set(e.target.value)}
        />
        <button className="primary">Create role</button>
      </form>
      {roles.data.map((r) => (
        <Grants key={JSON.stringify(r)} role={r} all={all} write={write} />
      ))}
    </>
  );
}
