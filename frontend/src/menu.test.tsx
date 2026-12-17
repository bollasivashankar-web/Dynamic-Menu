import { render, fireEvent, cleanup } from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { DynamicMenu } from "./DynamicMenu";
import { schema } from "./Editor";
import type { Item } from "./api";
afterEach(cleanup);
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
