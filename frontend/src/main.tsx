import { createRoot } from "react-dom/client";
import { useState, useEffect, useMemo } from "react";
import { BrowserRouter, Routes, Route, Link, Navigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Menu,
  LockKeyhole,
  LayoutDashboard,
  ListTree,
  Eye,
  Users,
  KeyRound,
  Settings,
  LogOut,
  Plus,
  Upload,
  ArrowUpRight,
} from "lucide-react";
import {
  api,
  useData,
  useTree,
  flat,
  message,
  client,
  type Item,
  type User,
} from "./api";
import { DynamicMenu, Website } from "./DynamicMenu";
import { Editor, type Selection } from "./Editor";
import { Rows } from "./Rows";
import { Access } from "./Access";
import "./style.css";
const sections = {
  Dashboard: LayoutDashboard,
  Menus: ListTree,
  Preview: Eye,
  Roles: Users,
  Permissions: KeyRound,
  Settings,
};
const brand = <div className="brand">AI Knowledge</div>;
function Login() {
  const [error, set] = useState("");
  return (
    <main className="login">
      <form
        className="panel pad"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const result = await api.post(
              "/auth/login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            client.clear();
            client.setQueryData(["/auth/me", ""], result.data);
            location.replace("/admin");
          } catch (err) {
            set(message(err));
          }
        }}
      >
        {brand}
        <h1>Sign in</h1>
        {location.search === "?changed" && (
          <p>Password changed. Sign in with your new password.</p>
        )}
        <label>
          Username
          <input name="username" required autoComplete="username" />
        </label>
        <label>
          Password
          <input
            name="password"
            required
            type="password"
            autoComplete="current-password"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary">Sign in</button>
        <Link to="/">Back to website</Link>
      </form>
    </main>
  );
}
function ChangePassword({ username }: { username: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <form
      className="panel pad"
      onSubmit={async (event) => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        if (fields.new_password !== fields.confirm_password)
          return setError("New passwords do not match");
        setBusy(true);
        setError("");
        try {
          await api.post("/auth/change-password", fields);
          client.clear();
          location.replace("/admin/login?changed");
        } catch (err) {
          setError(message(err));
          setBusy(false);
        }
      }}
    >
      <h2>Change password</h2>
      <p>Changing the password for {username} signs you out on every device.</p>
      <p>Use 8 to 256 characters for your new password.</p>
      <div className="max-w-md">
        <label>
          Current password
          <input
            type={show ? "text" : "password"}
            name="current_password"
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </label>
        <label>
          New password
          <input
            type={show ? "text" : "password"}
            name="new_password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={256}
          />
        </label>
        <label>
          Confirm new password
          <input
            type={show ? "text" : "password"}
            name="confirm_password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={256}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
          />{" "}
          Show passwords
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </button>
      </div>
    </form>
  );
}
function Admin({ user }: { user: User }) {
  const [page, go] = useState("Menus");
  const [group, choose] = useState(
    localStorage.getItem("group") || "main-navigation",
  );
  const [selection, select] = useState<Selection>();
  const [notice, set] = useState("");
  const [error, fail] = useState("");
  const [expanded, expand] = useState(false);
  const admin = ["ADMIN", "SUPER_ADMIN"].includes(user.role);
  const has = (p: string) => user.permissions.includes(p);
  const can = (p: string) => admin && has(p);
  const draft = has("menu.read");
  const tree = useTree(group, draft);
  const restricted =
    (page === "Roles" || page === "Permissions") && !has("role.manage");
  const dashboard = useData<{
    groups: string[];
    active: number;
    max_depth: number;
  }>("/admin/dashboard", group, draft);
  const perms = useData<string[]>("/permissions", "").data || [];
  const { items = [], revision = 0, published = 0 } = tree.data || {};
  const all = useMemo(() => flat(items), [items]);

  function change(value: string) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(value)) return fail("Invalid group name");
    localStorage.setItem("group", value);
    choose(value);
    select(undefined);
    fail("");
  }
  function edit(parent: string, item?: Item) {
    select({ parent, item, revision });
  }
  useEffect(() => {
    const timer = setTimeout(() => set(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  async function write(method: string, url: string, data?: unknown) {
    if (!admin) return;
    fail("");
    try {
      await api.request({
        method,
        url,
        data,
        params: { group },
        headers: { "If-Match": String(selection?.revision ?? revision) },
      });
      select(undefined);
      set(url.endsWith("publish") ? "Published" : "Changes saved");
      if (url.startsWith("/menus")) {
        await Promise.all(
          ["/menus/tree", "/admin/dashboard"].map((path) =>
            client.invalidateQueries({ queryKey: [path, group] }),
          ),
        );
      } else {
        await client.invalidateQueries();
      }
    } catch (e) {
      fail(message(e));
      tree.refetch();
    }
  }
  const groups = Array.from(
    new Set([group, ...(dashboard.data?.groups || [])]),
  );
  return (
    <div className="shell">
      <div className="mast">
        <header className="bar">
          {brand}
          <button
            className="navToggle"
            aria-expanded={expanded}
            aria-controls="sections"
            onClick={() => expand(!expanded)}
          >
            <Menu />
            Navigation
          </button>
          <div className="account">
            <span>
              {user.username}
              <small>{user.role.replaceAll("_", " ").toLowerCase()}</small>
            </span>
            <button
              className="logout"
              onClick={async () => {
                try {
                  await api.post("/auth/logout");
                  client.clear();
                  location.replace("/");
                } catch (e) {
                  fail(message(e));
                }
              }}
            >
              <LogOut />
              Sign out
            </button>
          </div>
        </header>
        <nav
          aria-label="Workspace"
          id="sections"
          className={expanded ? "expanded" : ""}
        >
          {Object.entries(sections).map(([label, Icon]) => {
            return (
              <button
                key={label}
                aria-current={page === label ? "page" : undefined}
                className={page === label ? "chosen" : ""}
                onClick={() => {
                  go(label);
                  expand(false);
                  fail("");
                }}
              >
                <Icon />
                {label}
              </button>
            );
          })}
        </nav>
      </div>
      <main>
        <article>
          <header className="context">
            <div className="groupPicker">
              <label htmlFor="group">Navigation group</label>
              <select
                id="group"
                aria-label="Navigation group"
                value={group}
                onChange={(e) => change(e.target.value)}
              >
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <button
                disabled={!can("menu.create") || !draft}
                aria-label="New group"
                onClick={() => {
                  const value = prompt("Name your navigation group");
                  if (value) change(value);
                }}
              >
                <Plus />
              </button>
            </div>
            <Link target="_blank" to={"/?group=" + group}>
              View website <ArrowUpRight />
            </Link>
          </header>
          <header className="heading">
            <div>
              <h1>{page}</h1>
              <div className="versions">
                {draft && (
                  <>
                    <span>
                      Draft <b>{revision}</b>
                    </span>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                <span>
                  Published <b>{published}</b>
                </span>
                {!admin && (
                  <span className="readonly">
                    <LockKeyhole />
                    Read only
                  </span>
                )}
              </div>
            </div>
            {page === "Menus" && tree.data && (
              <div className="flex gap-2">
                <button
                  disabled={!can("menu.create") || !draft}
                  className="secondary"
                  onClick={() => edit("")}
                >
                  <Plus /> Add link
                </button>
                <button
                  className="primary"
                  disabled={
                    !can("menu.publish") || !draft || revision === published
                  }
                  onClick={() =>
                    confirm("Publish the entire draft?") &&
                    write("post", "/menus/publish")
                  }
                >
                  <Upload /> Publish
                </button>
              </div>
            )}
          </header>
          {page === "Settings" && <ChangePassword username={user.username} />}
          {notice && <div role="status">{notice}</div>}
          {error && (
            <button role="alert" onClick={() => fail("")}>
              {error} ×
            </button>
          )}
          {restricted ? (
            <section className="panel pad restricted">
              <LockKeyhole />
              <h2>Access restricted</h2>
              <p>Your role does not have access to {page.toLowerCase()}</p>
            </section>
          ) : tree.error ? (
            <p role="alert">{message(tree.error)}</p>
          ) : !tree.data ? (
            <p>Loading…</p>
          ) : (
            <>
              {page === "Dashboard" && (
                <section className="stats">
                  {[
                    ["All links", all.length],
                    [
                      "Enabled",
                      dashboard.data?.active ??
                        all.filter((i) => i.is_active).length,
                    ],
                    ["Groups", groups.length],
                    ["Published version", published],
                  ].map(([label, value]) => (
                    <div className="panel pad" key={label}>
                      <small>{label}</small>
                      <h1>{value}</h1>
                    </div>
                  ))}
                </section>
              )}
              {page === "Menus" && (
                <Rows
                  key={group}
                  items={items}
                  can={(p) => draft && can(p)}
                  edit={edit}
                  write={write}
                />
              )}
              {selection && admin && draft && (
                <Editor
                  selection={selection}
                  items={all}
                  permissions={perms}
                  close={() => select(undefined)}
                  save={(body) =>
                    write(
                      selection.item ? "put" : "post",
                      "/menus" +
                        (selection.item ? "/" + selection.item.menu_id : ""),
                      body,
                    )
                  }
                />
              )}
              {page === "Preview" && (
                <section className="panel pad">
                  <h2>Top navigation</h2>
                  <DynamicMenu items={items} grants={user.permissions} />
                  <hr />
                  <h2>Sidebar</h2>
                  <DynamicMenu
                    sidebar
                    items={items}
                    grants={user.permissions}
                  />
                </section>
              )}
              {(page === "Roles" || page === "Permissions") && (
                <fieldset disabled={!can("permission.manage")}>
                  <Access all={perms} users={page === "Roles"} write={write} />
                </fieldset>
              )}
              {page === "Settings" && (
                <section className="panel pad">
                  <h2>Workspace settings</h2>
                  <p>
                    Maximum depth · {dashboard.data?.max_depth ?? "Restricted"}
                  </p>
                  <label>
                    Default group on this device
                    <select
                      value={group}
                      onChange={(e) => change(e.target.value)}
                    >
                      {groups.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <p>Live updates enabled · 30 second refresh fallback</p>
                </section>
              )}
            </>
          )}
        </article>
      </main>
    </div>
  );
}
function App() {
  const me = useData<User>("/auth/me", "");
  const group =
    new URLSearchParams(location.search).get("group") ||
    sessionStorage.getItem("group") ||
    "main-navigation";
  sessionStorage.setItem("group", group);
  const user = me.error ? undefined : me.data;
  if (me.isLoading && location.pathname.startsWith("/admin"))
    return <p>Loading…</p>;
  return (
    <Routes>
      <Route
        path="/admin/login"
        element={user ? <Navigate to="/admin" replace /> : <Login />}
      />
      <Route
        path="/admin/*"
        element={user ? <Admin user={user} /> : <Navigate to="/" replace />}
      />
      <Route
        path="*"
        element={
          <Website
            group={group}
            signedIn={!!user}
            grants={user?.permissions || []}
          />
        }
      />
    </Routes>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  </BrowserRouter>,
);
