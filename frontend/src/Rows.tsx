import { useState } from "react";
import {
  DndContext,
  useDraggable,
  useDroppable,
  pointerWithin,
  closestCenter,
} from "@dnd-kit/core";
import {
  GripVertical,
  ChevronRight,
  ChevronDown,
  Plus,
  Pencil,
  Trash2,
  ToggleLeft,
  ToggleRight,
  CornerDownRight,
} from "lucide-react";
import { type Item, flat } from "./api";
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
  filter,
}: {
  i: Item;
  level: number;
  p: Props;
  filter: string;
}) {
  const [closed, setClosed] = useState(false);
  const id = i.menu_id;
  const drag = useDraggable({
    id,
    disabled: !p.can("menu.reorder") || !!filter,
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
  if (
    filter &&
    !flat([i]).some((x) =>
      (x.title + " " + x.path).toLowerCase().includes(filter),
    )
  )
    return null;
  return (
    <>
      <div
        ref={drop.setNodeRef}
        className={"row " + (drop.isOver ? "over" : "")}
        style={{
          paddingLeft: 12 + level * 24,
          opacity: drag.isDragging ? 0.45 : 1,
        }}
      >
        <button
          ref={drag.setNodeRef}
          {...drag.attributes}
          {...drag.listeners}
          aria-label={"Drag " + i.title}
          className="grip"
        >
          <GripVertical />
        </button>
        <button
          disabled={!i.children.length}
          aria-label={"Expand or collapse " + i.title}
          onClick={() => setClosed(!closed)}
        >
          {closed ? <ChevronRight /> : <ChevronDown />}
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
        {p.can("menu.move") && (
          <span
            ref={nest.setNodeRef}
            title="Drop here to nest"
            className={"nest " + (nest.isOver ? "over" : "")}
          >
            <CornerDownRight />
          </span>
        )}
        {p.can("menu.update") && (
          <button
            aria-label={"Toggle " + i.title}
            onClick={() => p.write("patch", path, { is_active: !i.is_active })}
          >
            {i.is_active ? <ToggleRight /> : <ToggleLeft />}
          </button>
        )}
        {p.can("menu.create") && (
          <button
            aria-label={"Add under " + i.title}
            onClick={() => p.edit(id)}
          >
            <Plus />
          </button>
        )}
        {p.can("menu.update") && (
          <button
            aria-label={"Edit " + i.title}
            onClick={() => p.edit(i.parent_id || "", i)}
          >
            <Pencil />
          </button>
        )}
        {p.can("menu.delete") && (
          <button aria-label={"Delete " + i.title} onClick={remove}>
            <Trash2 />
          </button>
        )}
      </div>
      {(!closed || filter) &&
        i.children.map((c) => (
          <Row key={c.menu_id} p={p} level={level + 1} i={c} filter={filter} />
        ))}
    </>
  );
}
export function Rows(p: Props) {
  const [filter, set] = useState("");
  return (
    <section className="panel">
      <header>
        <input
          placeholder="Search links"
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
        <small>Drop on a row to reorder or on ↳ to nest</small>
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
          {p.items.map((i) => (
            <Row
              key={i.menu_id}
              i={i}
              level={0}
              p={p}
              filter={filter.toLowerCase()}
            />
          ))}
        </DndContext>
      </div>
      {!p.items.length && (
        <div className="empty">
          <h2>No links yet</h2>
          <p>Add a link to start this navigation group.</p>
        </div>
      )}
    </section>
  );
}
