import { render, fireEvent, cleanup } from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { DynamicMenu, PageContent } from "./DynamicMenu";
import { Editor, schema } from "./Editor";
import type { Item } from "./api";
afterEach(cleanup);
it("renders headings and only safe catalog links", () => {
  const v = render(
    <PageContent
      text={
        "## Models\n\n[Catalog](https://example.org)\n\n[Bad](javascript:alert(1))\n\n[Bad](https://user@example.org)"
      }
    />,
  );
  expect(v.getByRole("heading").textContent).toBe("Models");
  expect(v.getAllByRole("link")).toHaveLength(1);
  expect(v.getByRole("link").getAttribute("href")).toBe("https://example.org");
});
const item: Item = {
  menu_id: "1",
  title: "Example",
  path: "/link",
  parent_id: null,
  display_order: 1,
  icon: "",
  menu_type: "internal",
  target: "_self",
  required_permissions: [],
  is_active: true,
  is_visible: true,
  slug: "example",
  children: [],
  description: "",
};
it("offers valid positions and saves a numeric order when changing parent", async () => {
  const other = { ...item, menu_id: "2", display_order: 2 };
  let saved: unknown;
  const v = render(
    <Editor
      selection={{ item: other, parent: "", revision: 1 }}
      items={[item, other]}
      permissions={[]}
      close={() => {}}
      save={(body) => (saved = body)}
    />,
  );
  const position = v.getByRole("combobox", {
    name: "Position",
  }) as HTMLSelectElement;
  expect(position.options.length).toBe(2);
  expect(position.value).toBe("2");
  fireEvent.change(v.getByLabelText("Parent"), { target: { value: "1" } });
  expect(position.options.length).toBe(1);
  expect(position.value).toBe("1");
  fireEvent.click(v.getByText("Save draft"));
  await expect
    .poll(() => saved)
    .toMatchObject({ parent_id: "1", display_order: 1 });
});
function view(items: Item[]) {
  return render(
    <MemoryRouter>
      <DynamicMenu items={items} grants={[]} />
    </MemoryRouter>,
  );
}
it("renders nothing from an empty response", () =>
  expect(view([]).queryAllByRole("link")).toHaveLength(0));
it("opens nested links", () => {
  const v = view([{ ...item, children: [{ ...item, title: "Nested" }] }]);
  fireEvent.click(v.getByLabelText("Expand Example"));
  expect(v.getByText("Nested").getAttribute("href")).toBe("/link");
});
it("filters restricted parents", () =>
  expect(
    view([
      { ...item, required_permissions: ["menu.read"], children: [item] },
    ]).queryByText("Example"),
  ).toBeNull());
it("filters disabled links", () =>
  expect(
    view([{ ...item, is_active: false }]).queryByText("Example"),
  ).toBeNull());
it("validates fields", () => {
  expect(schema.safeParse({ ...item, parent_id: "" }).success).toBe(true);
  expect(
    schema.safeParse({ ...item, parent_id: "", path: "javascript:void(0)" })
      .success,
  ).toBe(false);
});
