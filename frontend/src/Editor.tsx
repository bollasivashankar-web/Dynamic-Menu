import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { flat, type Item } from "./api";
import { X } from "lucide-react";
export const schema = z
  .object({
    title: z.string().trim().min(1).max(100),
    slug: z.string().regex(/^[a-z0-9_-]{1,100}$/),
    path: z.string().min(1).max(2048),
    parent_id: z.string(),
    display_order: z.number().int().positive(),
    icon: z.string().regex(/^[a-zA-Z0-9-]{0,50}$/),
    description: z.string().max(5000),
    menu_type: z.enum(["internal", "external"]),
    target: z.enum(["_self", "_blank"]),
    is_active: z.boolean(),
    is_visible: z.boolean(),
    required_permissions: z.array(z.string()),
  })
  .refine(
    (x) =>
      x.menu_type === "internal"
        ? /^\/(?!\/)/.test(x.path)
        : /^https:\/\//.test(x.path),
    {
      path: ["path"],
      message: "Enter a local path or HTTPS URL matching the link type",
    },
  );
export type Selection = { item?: Item; parent: string; revision: number };
export function Editor({
  selection,
  items,
  permissions,
  close,
  save,
}: {
  selection: Selection;
  items: Item[];
  permissions: string[];
  close: () => void;
  save: (body: unknown) => void;
}) {
  const { item, parent } = selection;
  const exclude = new Set(item ? flat([item]).map((x) => x.menu_id) : []);
  const lastPosition = (parentId: string) =>
    items.filter(
      (x) => (x.parent_id ?? "") === parentId && x.menu_id !== item?.menu_id,
    ).length + 1;
  const {
    register,
    formState: { errors },
    handleSubmit,
    setValue,
    getValues,
    watch,
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: item
      ? { ...item, parent_id: parent }
      : {
          parent_id: parent,
          display_order: lastPosition(parent),
          is_active: true,
          is_visible: true,
          required_permissions: [],
          icon: "",
          description: "",
          target: "_self",
          menu_type: "internal",
        },
  });
  const count = lastPosition(watch("parent_id"));
  useEffect(() => {
    if (getValues("display_order") > count) setValue("display_order", count);
  }, [count, getValues, setValue]);
  return (
    <div className="shade">
      <form
        role="dialog"
        aria-label="Menu editor"
        className="panel editor"
        onSubmit={handleSubmit((v) =>
          save({ ...v, parent_id: v.parent_id || null }),
        )}
      >
        <header>
          <h2>{item ? "Edit link" : "New link"}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <label>
          Title
          <input
            autoFocus
            {...register("title", {
              onBlur: (e) => {
                if (!getValues("slug"))
                  setValue(
                    "slug",
                    e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
                  );
              },
            })}
          />
        </label>
        <label>
          Slug
          <input {...register("slug")} />
        </label>
        <label>
          Parent
          <select {...register("parent_id")}>
            <option value="">Top level</option>
            {items
              .filter((i) => !exclude.has(i.menu_id))
              .map((i) => (
                <option key={i.menu_id} value={i.menu_id}>
                  {i.title} · {i.path}
                </option>
              ))}
          </select>
        </label>
        <label>
          Position
          <select {...register("display_order", { valueAsNumber: true })}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <label>
          Link type
          <select {...register("menu_type")}>
            <option value="internal">Internal</option>
            <option value="external">External</option>
          </select>
        </label>
        <label>
          Destination
          <input placeholder="/ or https://" {...register("path")} />
        </label>
        <label>
          Open in
          <select {...register("target")}>
            <option value="_self">Same tab</option>
            <option value="_blank">New tab</option>
          </select>
        </label>
        <label>
          Lucide icon
          <input placeholder="e.g. globe" {...register("icon")} />
        </label>
        <label className="wide">
          Description
          <textarea rows={7} maxLength={5000} {...register("description")} />
          <small>
            Separate paragraphs with a blank line. Use ## Heading or
            [Label](https://example.org) on its own line.
          </small>
        </label>
        <label>
          <input type="checkbox" {...register("is_active")} /> Enabled
        </label>
        <label>
          <input type="checkbox" {...register("is_visible")} /> Visible
        </label>
        <details className="wide">
          <summary>Required permissions</summary>
          {permissions.map((p) => (
            <label key={p}>
              <input
                type="checkbox"
                value={p}
                {...register("required_permissions")}
              />{" "}
              {p}
            </label>
          ))}
        </details>
        {Object.keys(errors).length > 0 && (
          <p role="alert" className="wide">
            Check {Object.keys(errors).join(", ")}. {errors.path?.message}
          </p>
        )}
        <button className="primary wide">Save draft</button>
      </form>
    </div>
  );
}
