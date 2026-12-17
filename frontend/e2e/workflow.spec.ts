import { test, expect } from "@playwright/test";
test("manage, drag, publish and stream a real tree", async ({
  page,
  browser,
}) => {
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (err) => console.error(err.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      console.log(r.url(), r.status());
  });
  await page.goto("/admin");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Sign in").click();
  async function add(title: string, parent?: string) {
    await button(parent ? "Add under " + parent : "Add link").click();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Destination").fill("/" + title);
    await button("Save draft").click();
    await expect(button("Edit " + title)).toBeVisible();
  }
  await add("Alpha");
  await add("Beta", "Alpha");
  await add("Gamma", "Beta");
  await add("Delta");
  await button("Edit Beta").click();
  await page.getByLabel("Title").fill("Updated");
  await page.getByLabel("Destination").fill("/new");
  await page.getByLabel("Parent").selectOption({ index: 2 });
  await button("Save draft").click();
  await expect(button("Edit Updated")).toBeVisible();
  await expect(page.locator(".row strong")).toHaveText([
    "Alpha",
    "Delta",
    "Updated",
    "Gamma",
  ]);
  await button("Drag Delta").dragTo(
    page.locator(".row").filter({ hasText: "Alpha" }).locator("strong"),
    { steps: 12 },
  );
  await expect(page.locator(".row strong")).toHaveText([
    "Delta",
    "Updated",
    "Gamma",
    "Alpha",
  ]);
  await page.reload();
  await expect(page.locator(".row strong")).toHaveText([
    "Delta",
    "Updated",
    "Gamma",
    "Alpha",
  ]);
  await button("Toggle Alpha").click();
  await expect(page.getByText("Disabled")).toBeVisible();
  const site = await browser.newPage();
  await site.goto("http://127.0.0.1:5173/");
  await expect(site.getByText("No public links available.")).toBeVisible();
  const blocked = await site.request.post(
    "http://127.0.0.1:5173/api/v1/menus/publish",
    { headers: { "If-Match": "7" } },
  );
  expect(blocked.status()).toBe(401);
  await button("Publish").click();
  await expect(site.getByText("Delta", { exact: true })).toBeVisible({
    timeout: 8000,
  });
  await expect(site.getByText("Alpha")).toHaveCount(0);
  await site.getByLabel("Expand Delta").click();
  await expect(site.getByText("Updated")).toHaveAttribute("href", "/new");
  await site.getByLabel("Expand Updated").click();
  await expect(site.getByText("Gamma")).toBeVisible();
  await button("Toggle Alpha").click();
  await expect(page.getByText("Disabled")).toHaveCount(0);
  await button("Publish").click();
  await expect(site.getByText("Alpha")).toBeVisible({ timeout: 8000 });
  await button("Versions").click();
  await expect(button("Restore")).toHaveCount(2);
  await button("Restore").last().click();
  await expect(site.getByText("Alpha")).toHaveCount(0, { timeout: 8000 });
  await site.setViewportSize({ width: 390, height: 800 });
  await site.getByRole("button", { name: "Navigation" }).click();
  await expect(site.getByText("Delta")).toBeVisible();
  await site.close();
});

test("create a custom role and change grants", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Permissions" }).click();
  await page.getByPlaceholder("Custom role name").fill("QA_REVIEW");
  await page.getByRole("button", { name: "Create role" }).click();
  const detail = page.locator("details").filter({ hasText: "QA_REVIEW" });
  await detail.locator("summary").click();
  await detail.getByLabel("menu.read").check();
  await detail.getByRole("button", { name: "Update grants" }).click();
  await expect(detail.locator("summary")).toContainText("1 permissions");
});
