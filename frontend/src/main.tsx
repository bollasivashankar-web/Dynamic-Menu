import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  GitFork,
  LayoutDashboard,
  ListTree,
  History,
  Eye,
  Users,
  KeyRound,
  ScrollText,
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
  type Tree,
  type User,
} from "./api";
import { DynamicMenu, Website } from "./DynamicMenu";
import { Editor, type Selection } from "./Editor";
import { Rows } from "./Rows";
import { Access } from "./Access";
import "./style.css";
const pages = [
  "Dashboard",
  "Menus",
  "Preview",
  "Versions",
  "Roles",
  "Permissions",
  "Audit logs",
  "Settings",
];
const icons = [
  LayoutDashboard,
  ListTree,
  Eye,
  History,
  Users,
  KeyRound,
  ScrollText,
  Settings,
];
const brand = (
  <div className="brand">
    <GitFork /> Canopy
  </div>
);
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
            location.reload();
          } catch (err) {
            set(message(err));
          }
        }}
      >
        {brand}
        <h1>Sign in</h1>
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
      </form>
    </main>
  );
}
type Entry = {
  cursor: string;
  action: string;
  revision: number;
  actor: string;
  created_at: string;
  source?: number;
  menu_id?: string;
};
function HistoryList({
  audit,
  group,
  rollback,
  grants,
}: {
  audit: boolean;
  group: string;
  rollback?: (v: number) => void;
  grants: string[];
}) {
  const [after, set] = useState("");
  const [view, show] = useState(0);
  const list = useData<Entry[]>(
    (audit ? "/admin/audit-logs" : "/menus/versions") +
      "?limit=20&after=" +
      encodeURIComponent(after),
    group,
  );
  const selected = useData<Tree>("/menus/versions/" + view, group, !!view);
  if (list.error) return <p role="alert">{message(list.error)}</p>;
  return (
    <section className="panel pad">
      {selected.data && (
        <>
          <h2>Release {view}</h2>
          <DynamicMenu sidebar items={selected.data.items} grants={grants} />
        </>
      )}
      {list.data?.map((x) => (
        <header key={x.cursor}>
          <div>
            <b>
              #{x.revision} · {x.action} {x.source && "from #" + x.source}
            </b>
            <small>
              {x.actor} · {new Date(x.created_at).toLocaleString()} {x.menu_id}
            </small>
          </div>
          {!audit && (
            <div>
              <button onClick={() => show(x.revision)}>Inspect</button>
              {rollback && (
                <button
                  onClick={() =>
                    confirm(
                      "Restore release " +
                        x.revision +
                        " to both draft and website?",
                    ) && rollback(x.revision)
                  }
                >
                  Restore
                </button>
              )}
            </div>
          )}
        </header>
      ))}
      {!list.data?.length && (
        <p>{list.isLoading ? "Loading…" : "No records"}</p>
      )}
      {after && <button onClick={() => set("")}>Latest</button>}
      {list.data?.length === 20 && (
        <button onClick={() => set(list.data![19].cursor)}>Older</button>
      )}
    </section>
  );
}
function Admin({ user }: { user: User }) {
  const [page, go] = useState(1);
  const [group, choose] = useState(
    localStorage.getItem("group") || "main-navigation",
  );
  const [selection, select] = useState<Selection>();
  const [notice, set] = useState("");
  const [error, fail] = useState("");
  const tree = useTree(group, true);
  const dashboard = useData<{
    groups: string[];
    active: number;
    max_depth: number;
  }>("/admin/dashboard", group);
  const perms = useData<string[]>("/permissions", "").data || [];
  const { items = [], revision = 0, published = 0 } = tree.data || {};
  const all = flat(items);
  const can = (p: string) => user.permissions.includes(p);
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
      set(
        url.endsWith("publish")
          ? "Published"
          : url.endsWith("rollback")
            ? "Release restored"
            : "Changes saved",
      );
      await client.invalidateQueries();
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
      <aside>
        {brand}
        <small>Workspace</small>
        {pages.map((label, index) => {
          const Icon = icons[index];
          if (
            ([4, 5].includes(index) &&
              !(can("role.manage") && can("permission.manage"))) ||
            (index === 6 && !can("audit.read"))
          )
            return null;
          return (
            <button
              key={label}
              className={page === index ? "chosen" : ""}
              onClick={() => {
                go(index);
                fail("");
              }}
            >
              <Icon />
              {label}
            </button>
          );
        })}
        <button
          className="logout"
          onClick={async () => {
            try {
              await api.post("/auth/logout");
              client.clear();
              location.reload();
            } catch (e) {
              fail(message(e));
            }
          }}
        >
          <LogOut />
          Sign out
        </button>
      </aside>
      <main>
        <header className="top">
          <span>
            Workspace / <b>{pages[page]}</b>
          </span>
          <span>
            {user.username} · {user.role}
          </span>
        </header>
        <article>
          <header>
            <div>
              <small>Navigation group</small>
              <div className="flex">
                <select
                  aria-label="Navigation group"
                  value={group}
                  onChange={(e) => change(e.target.value)}
                >
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                {can("menu.create") && (
                  <button
                    aria-label="New group"
                    onClick={() => {
                      const value = prompt("Name your navigation group");
                      if (value) change(value);
                    }}
                  >
                    <Plus />
                  </button>
                )}
              </div>
            </div>
            <Link target="_blank" to={"/?group=" + group}>
              View website <ArrowUpRight />
            </Link>
          </header>
          <header className="heading">
            <div>
              <h1>{pages[page]}</h1>
              <p>
                Draft {revision} · Published {published}
              </p>
            </div>
            {page === 1 && tree.data && (
              <div className="flex gap-2">
                {can("menu.create") && (
                  <button className="secondary" onClick={() => edit("")}>
                    <Plus /> Add link
                  </button>
                )}
                {can("menu.publish") && (
                  <button
                    className="primary"
                    disabled={revision === published}
                    onClick={() =>
                      confirm("Publish the entire draft?") &&
                      write("post", "/menus/publish")
                    }
                  >
                    <Upload /> Publish
                  </button>
                )}
              </div>
            )}
          </header>
          {notice && <div role="status">{notice}</div>}
          {error && (
            <button role="alert" onClick={() => fail("")}>
              {error} ×
            </button>
          )}
          {tree.error ? (
            <p role="alert">{message(tree.error)}</p>
          ) : !tree.data ? (
            <p>Loading…</p>
          ) : (
            <>
              {page === 0 && (
                <section className="stats">
                  {[
                    ["All links", all.length],
                    ["Enabled", dashboard.data?.active],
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
              {page === 1 && (
                <Rows
                  key={group}
                  items={items}
                  can={can}
                  edit={edit}
                  write={write}
                />
              )}
              {selection && (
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
              {page === 2 && (
                <section className="panel pad">
                  <DynamicMenu items={items} grants={user.permissions} />
                  <hr />
                  <DynamicMenu
                    sidebar
                    items={items}
                    grants={user.permissions}
                  />
                </section>
              )}
              {(page === 3 || page === 6) && (
                <HistoryList
                  key={group + page}
                  audit={page === 6}
                  group={group}
                  grants={user.permissions}
                  rollback={
                    can("menu.rollback")
                      ? (v) =>
                          write("post", "/menus/versions/" + v + "/rollback")
                      : undefined
                  }
                />
              )}
              {(page === 4 || page === 5) && (
                <Access all={perms} users={page === 4} write={write} />
              )}
              {page === 7 && (
                <section className="panel pad">
                  <h2>Workspace settings</h2>
                  <p>Maximum depth · {dashboard.data?.max_depth}</p>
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
  if (me.isLoading) return <p>Loading…</p>;
  return (
    <Routes>
      <Route
        path="/admin/*"
        element={me.data && !me.error ? <Admin user={me.data} /> : <Login />}
      />
      <Route
        path="*"
        element={
          <Website
            group={group}
            grants={me.error ? [] : me.data?.permissions || []}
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
