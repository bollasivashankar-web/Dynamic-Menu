import { useMemo, useState } from "react";
import {
  DndContext,
  useDraggable,
  useDroppable,
  pointerWithin,
  closestCenter,
} from "@dnd-kit/core";
import {
  GripVertical,
  ListTree,
  Search,
  ChevronRight,
  ChevronDown,
  Plus,
  Pencil,
  Trash2,
  ToggleLeft,
  ToggleRight,
  CornerDownRight,
} from "lucide-react";
import { type Item, flat, matchingBranches } from "./api";
type Props = {
  items: Item[];
  can: (p: string) => boolean;
  edit: (parent: string, item?: Item) => void;
  write: (method: string, path: string, data?: unknown) => void;
};
function Row({
  i,
  level,
  p,
  visible,
}: {
  i: Item;
  level: number;
  p: Props & { collapsed: Set<string>; toggle: (id: string) => void };
  visible: Set<string> | null;
}) {
  const closed = p.collapsed.has(i.menu_id);
  const id = i.menu_id;
  const drag = useDraggable({
    id,
    disabled: !p.can("menu.reorder") || !!visible,
  });
  const drop = useDroppable({ id });
  const nest = useDroppable({ id: "nest" + id, disabled: !p.can("menu.move") });
  const path = "/menus/" + id;
  function remove() {
    const mode = i.children.length
      ? prompt(
          "Type promote to move children up or recursive to delete the entire branch.",
        )
      : "reject";
    if (
      mode &&
      ["promote", "recursive", "reject"].includes(mode) &&
      confirm("Delete " + i.title + " (" + mode + ")?")
    )
      p.write("delete", path + "?mode=" + mode);
  }
  return (
    <>
      <div
        ref={drop.setNodeRef}
        className={"row " + (drop.isOver ? "over" : "")}
        style={{
          paddingLeft: 12 + Math.min(level, 6) * 20,
          opacity: drag.isDragging ? 0.45 : 1,
        }}
      >
        {level > 0 && <span aria-hidden="true" className="branch" />}
        <button
          ref={drag.setNodeRef}
          {...drag.attributes}
          {...drag.listeners}
          aria-label={"Drag " + i.title}
          className="grip"
          disabled={!p.can("menu.reorder") || !!visible}
        >
          <GripVertical />
        </button>
        <button
          className="disclosure"
          aria-expanded={i.children.length ? !closed || !!visible : undefined}
          disabled={!i.children.length || !!visible}
          aria-label={"Expand or collapse " + i.title}
          onClick={() => p.toggle(id)}
        >
          {closed && !visible ? <ChevronRight /> : <ChevronDown />}
        </button>
        <div className="grow">
          <strong>{i.title}</strong>
          <small>{i.path}</small>
        </div>
        <span
          className={"badge " + (!i.is_active || !i.is_visible ? "off" : "")}
        >
          {!i.is_active ? "Disabled" : !i.is_visible ? "Hidden" : "Active"}
        </span>
        <div className="rowActions">
          <span
            ref={nest.setNodeRef}
            aria-disabled={!p.can("menu.move") || !!visible}
            title={
              p.can("menu.move") && !visible
                ? "Drop here to nest"
                : "Nesting disabled"
            }
            className={"nest " + (nest.isOver ? "over" : "")}
          >
            <CornerDownRight />
          </span>
          <button
            disabled={!p.can("menu.update")}
            aria-label={"Toggle " + i.title}
            onClick={() => p.write("patch", path, { is_active: !i.is_active })}
          >
            {i.is_active ? <ToggleRight /> : <ToggleLeft />}
          </button>
          <button
            disabled={!p.can("menu.create")}
            aria-label={"Add under " + i.title}
            onClick={() => p.edit(id)}
          >
            <Plus />
          </button>
          <button
            disabled={!p.can("menu.update")}
            aria-label={"Edit " + i.title}
            onClick={() => p.edit(i.parent_id || "", i)}
          >
            <Pencil />
          </button>
          <button
            disabled={!p.can("menu.delete")}
            aria-label={"Delete " + i.title}
            onClick={remove}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      {(!closed || visible) &&
        i.children.map(
          (c) =>
            (!visible || visible.has(c.menu_id)) && (
              <Row
                key={c.menu_id}
                p={p}
                level={level + 1}
                i={c}
                visible={visible}
              />
            ),
        )}
    </>
  );
}
export function Rows(p: Props) {
  const [filter, set] = useState("");
  const [collapsed, setCollapsed] = useState(new Set<string>());
  function toggle(id: string) {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    setCollapsed(next);
  }
  const rowProps = { ...p, collapsed, toggle };
  const visible = useMemo(
    () => matchingBranches(p.items, filter),
    [p.items, filter],
  );
  return (
    <section className="panel">
      <header>
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search links"
            placeholder="Search links"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <small aria-live="polite">
          {visible && p.can("menu.reorder")
            ? "Clear search to reorder links"
            : !p.can("menu.reorder")
              ? "Only administrators can change navigation"
              : p.items.length
                ? "Drag to reorder or drop on the arrow to nest"
                : null}
        </small>
      </header>
      <div className="scroll">
        <DndContext
          collisionDetection={(args) =>
            args.pointerCoordinates
              ? pointerWithin(args).sort(
                  (a, b) =>
                    Number(String(b.id).startsWith("nest")) -
                    Number(String(a.id).startsWith("nest")),
                )
              : closestCenter(args)
          }
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const nest = String(over.id).startsWith("nest");
            const target = flat(p.items).find(
              (i) => i.menu_id === String(over.id).replace(/^nest/, ""),
            );
            if (target)
              p.write("patch", "/menus/reorder", {
                menu_id: active.id,
                parent_id: nest ? target.menu_id : target.parent_id,
                display_order: nest
                  ? target.children.length + 1
                  : target.display_order,
              });
          }}
        >
          {p.items.map(
            (i) =>
              (!visible || visible.has(i.menu_id)) && (
                <Row
                  key={i.menu_id}
                  i={i}
                  level={0}
                  p={rowProps}
                  visible={visible}
                />
              ),
          )}
        </DndContext>
      </div>
      {visible?.size === 0 && p.items.length > 0 && (
        <p className="pad" role="status">
          No matching links
        </p>
      )}
      {!p.items.length && (
        <div className="empty">
          <ListTree />
          <h2>No links yet</h2>
          <p>
            {p.can("menu.create")
              ? "Use Add link to start this navigation group"
              : "An administrator can add links to this group"}
          </p>
        </div>
      )}
    </section>
  );
}
