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
  await expect(page).toHaveURL("http://127.0.0.1:5189/");
  await page.getByRole("link", { name: "Login" }).click();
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
  const search = page.getByLabel("Search links");
  await button("Expand or collapse Alpha").click();
  await search.fill(" /GaMmA ");
  await expect(page.locator(".row strong")).toHaveText([
    "Alpha",
    "Beta",
    "Gamma",
  ]);
  await expect(button("Drag Alpha")).toBeDisabled();
  await expect(page.getByText("Clear search to reorder links")).toBeVisible();
  await search.fill("missing");
  await expect(page.getByText("No matching links")).toBeVisible();
  await search.clear();
  await expect(page.locator(".row strong")).toHaveText(["Alpha", "Delta"]);
  await button("Expand or collapse Alpha").click();
  await button("Add link").click();
  const position = page.getByRole("combobox", { name: "Position" });
  await expect(position.locator("option")).toHaveText(["1", "2", "3"]);
  await expect(position).toHaveValue("3");
  await button("Close").click();
  await button("Edit Delta").click();
  await expect(position.locator("option")).toHaveText(["1", "2"]);
  await expect(position).toHaveValue("2");
  await position.selectOption("1");
  await expect(position).toHaveValue("1");
  await button("Close").click();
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
  await site.goto("http://127.0.0.1:5189/");
  await expect(site.getByText("No public links available.")).toBeVisible();
  const blocked = await site.request.post(
    "http://127.0.0.1:5189/api/v1/menus/publish",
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
  await expect(button("Versions")).toHaveCount(0);
  await expect(button("Audit logs")).toHaveCount(0);
  await expect(
    site.getByRole("link", { name: "AI Knowledge", exact: true }),
  ).toBeVisible();
  await site.setViewportSize({ width: 390, height: 800 });
  await site.getByRole("button", { name: "Navigation" }).click();
  await expect(site.getByText("Delta")).toBeVisible();
  await site.close();
  await button("Sign out").click();
  await expect(page.getByRole("link", { name: "Delta" })).toBeVisible();
  await page.getByRole("link", { name: "Login" }).click();
  await page.getByLabel("Username").fill("editor");
  await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
  await button("Sign in").click();
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  await expect(page.locator("#sections button")).toHaveCount(6);
  for (const label of [
    "Add link",
    "New group",
    "Publish",
    "Edit Delta",
    "Toggle Delta",
    "Delete Delta",
    "Drag Delta",
    "Add under Delta",
  ]) {
    await expect(button(label)).toBeVisible();
    await expect(button(label)).toBeDisabled();
  }
  await page.screenshot({ path: test.info().outputPath("desktop.png") });
  await button("Expand or collapse Delta").click();
  await expect(button("Edit Gamma")).toHaveCount(0);
  await button("Roles").click();
  await expect(page.getByText("Access restricted")).toBeVisible();
  await expect(button("Versions")).toHaveCount(0);
  await expect(button("Audit logs")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 820 });
  await button("Navigation").click();
  await button("Menus").click();
  await expect(button("Edit Delta")).toBeDisabled();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath("mobile.png") });
});

test("create a custom role and change grants", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL("http://127.0.0.1:5189/");
  await page.getByRole("link", { name: "Login" }).click();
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

test("change own password in Settings and sign back in", async ({ page }) => {
  const next = crypto.randomUUID().slice(0, 8);
  async function login(password: string) {
    await page.getByLabel("Username").fill("manager");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await page.goto("/admin/login");
  await login(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Current password").fill(process.env.ADMIN_PASSWORD!);
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm new password").fill(next);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(
    page.getByText("Password changed. Sign in with your new password."),
  ).toBeVisible();
  await login(next);
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
});
