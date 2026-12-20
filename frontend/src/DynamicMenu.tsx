import { Link, NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
import { Menu, ChevronDown, ArrowUpRight } from "lucide-react";
import { DynamicIcon, iconNames } from "lucide-react/dynamic";
import { type Item, useTree } from "./api";
const icons = new Map(iconNames.map((name) => [name as string, name]));
function LinkItem({ item, grants }: { item: Item; grants: string[] }) {
  const [open, set] = useState(false);
  if (
    !item.is_visible ||
    !item.is_active ||
    !item.required_permissions.every((x) => grants.includes(x))
  )
    return null;
  const icon = icons.get(item.icon);
  const label = (
    <>
      {icon && <DynamicIcon name={icon} />} {item.title}
    </>
  );
  return (
    <li
      onKeyDown={(e) => {
        if (e.key === "Escape") set(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) set(false);
      }}
    >
      <div>
        {item.menu_type === "internal" ? (
          <NavLink end to={item.path} target={item.target} rel="noopener">
            {label}
          </NavLink>
        ) : (
          <a href={item.path} target={item.target} rel="noopener noreferrer">
            {label}
          </a>
        )}
        {item.children.length > 0 && (
          <button
            aria-label={"Expand " + item.title}
            aria-expanded={open}
            onClick={() => set(!open)}
          >
            <ChevronDown />
          </button>
        )}
      </div>
      {open && (
        <ul>
          {item.children.map((i) => (
            <LinkItem key={i.menu_id} item={i} grants={grants} />
          ))}
        </ul>
      )}
    </li>
  );
}
export function DynamicMenu({
  items,
  grants,
  sidebar = false,
}: {
  items: Item[];
  grants: string[];
  sidebar?: boolean;
}) {
  const [open, set] = useState(false);
  return (
    <nav
      className={
        "dynamic " + (sidebar ? "vertical " : "") + (open ? "opened" : "")
      }
    >
      <button
        className="mobile"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        <Menu /> Navigation
      </button>
      <ul>
        {items.map((i) => (
          <LinkItem key={i.menu_id} item={i} grants={grants} />
        ))}
      </ul>
    </nav>
  );
}
export function PageContent({ text }: { text: string }) {
  return text.split(/\n\s*\n/).map((block, index) => {
    if (block.startsWith("## ")) return <h2 key={index}>{block.slice(3)}</h2>;
    const link = block.match(/^\[([^\]\n]+)\]\((https:\/\/[^\s()\\]+)\)$/);
    const url = link && URL.canParse(link[2]) ? new URL(link[2]) : null;
    if (link && url && !url.username && !url.password)
      return (
        <a
          key={index}
          className="resource"
          href={link[2]}
          target="_blank"
          rel="noopener noreferrer"
        >
          {link[1]}
          <ArrowUpRight aria-hidden="true" />
        </a>
      );
    return <p key={index}>{block}</p>;
  });
}
export function Website({
  signedIn,
  group,
  grants,
}: {
  signedIn: boolean;
  group: string;
  grants: string[];
}) {
  const tree = useTree(group, false);
  const location = useLocation();
  function find(rows: Item[]): Item | undefined {
    for (const r of rows) {
      if (r.path === location.pathname) return r;
      const sub = find(r.children);
      if (sub) return sub;
    }
  }
  const page = find(tree.data?.items || []);
  return (
    <main className="website">
      <header>
        <Link to="/" className="brand">
          AI Knowledge
        </Link>
        <DynamicMenu items={tree.data?.items || []} grants={grants} />
        <a href={signedIn ? "/admin" : "/admin/login"}>
          Login
        </a>
      </header>
      <section>
        <h1>
          {tree.isError
            ? "Navigation unavailable"
            : tree.isLoading
              ? "Loading…"
              : (page?.title ??
                (location.pathname === "/" ? "Welcome" : "Page unavailable"))}
        </h1>
        {page?.description && <PageContent text={page.description} />}
        {tree.data?.items.length === 0 && <p>No public links available.</p>}
      </section>
    </main>
  );
}
