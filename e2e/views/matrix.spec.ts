import { expect, login, resetDb, test, collectConsoleErrors } from "../fixtures";
import { boardFull, colByKey, createView, loginApi, weekDay } from "./helpers";

test.describe("views: matrix", () => {
  test.beforeEach(async ({ request, page }) => {
    await resetDb(request);
    await login(page, "admin");
    await loginApi(request);
  });

  test("hours per day for client > project > lines, with totals, filters and period navigation", async ({ page, request }) => {
    const errors = collectConsoleErrors(page);
    expect((await request.post("/api/v1/admin/templates", { data: { action: "all" } })).ok()).toBeTruthy();
    const boards = (await (await request.get("/api/v1/boards")).json()) as { id: string; name: string }[];
    const id = (n: string) => boards.find((b) => b.name === n)!.id;
    const post = async (data: Record<string, unknown>) => { const r = await request.post("/api/v1/items", { data }); expect(r.ok()).toBeTruthy(); return (await r.json()) as { id: string }; };
    const acme = await post({ boardId: id("Klanten"), name: "Acme" });
    const beta = await post({ boardId: id("Klanten"), name: "Beta" });
    const web = await post({ boardId: id("Projecten & Fases"), name: "Website", values: { klant: [acme.id] } });
    const shop = await post({ boardId: id("Projecten & Fases"), name: "Shop", values: { klant: [beta.id] } });
    const uren = id("Urenregistratie");
    const line = async (name: string, klant: string, fase: string, date: string, hours: number) => {
      const it = await post({ boardId: uren, name, values: { klant: [klant], fase: [fase], uren_dev: hours } });
      expect((await request.put(`/api/v1/items/${it.id}/values`, { data: { datum: date } })).ok()).toBeTruthy();
    };
    await line("Homepage bouwen", acme.id, web.id, weekDay(0), 3);
    await line("Contactformulier", acme.id, web.id, weekDay(1), 2.5);
    await line("Checkout", beta.id, shop.id, weekDay(1), 4);
    await line("Vorige week", acme.id, web.id, weekDay(-7), 6);

    const full = await boardFull(request, uren);
    const v = await createView(request, uren, "matrix", "Matrix", {
      dateColumnId: colByKey(full, "datum").id, valueColumnIds: [colByKey(full, "uren_dev").id, colByKey(full, "uren_pm").id],
      groupColumnId: colByKey(full, "klant").id, rowColumnId: colByKey(full, "fase").id, showItems: true, period: "week", showWeekends: true,
    });
    await page.goto(`/boards/${uren}?view=${v.id}`);
    await expect(page.getByTestId("mx-table")).toBeVisible();

    const totals = page.getByTestId("mx-totals");
    await expect(totals).toHaveAttribute("data-total", "9.5");
    await expect(page.locator('[data-testid="mx-row"][data-depth="0"]')).toHaveCount(2);
    const acmeRow = page.locator('[data-testid="mx-row"][data-label="Acme"]');
    await expect(acmeRow).toHaveAttribute("data-total", "5.5");
    await expect(acmeRow.locator(`td[data-day="${weekDay(1)}"]`)).toHaveText("2,5");
    await expect(page.locator('[data-testid="mx-row"][data-label="Website"]')).toHaveAttribute("data-depth", "1");
    await expect(page.getByTestId("mx-item")).toHaveCount(3);

    // filter on client: only Acme, and the project filter only offers Acme's projects
    await page.getByTestId("mx-filter-klant").click();
    await page.locator('[data-testid="mx-filter-option"][data-label="Acme"]').check();
    await page.getByTestId("mx-title").click();
    await expect(totals).toHaveAttribute("data-total", "5.5");
    await page.getByTestId("mx-filter-fase").click();
    await expect(page.getByTestId("mx-filter-option")).toHaveCount(1);
    await page.getByTestId("mx-title").click();

    // tickets off, collapse, and an item opens the item panel
    await page.getByTestId("mx-show-items").uncheck();
    await expect(page.getByTestId("mx-item")).toHaveCount(0);
    await page.getByTestId("mx-show-items").check();
    await page.locator('[data-testid="mx-item"][data-label="Homepage bouwen"] button').click();
    await expect(page.getByTestId("item-panel")).toBeVisible();
    await page.keyboard.press("Escape");

    // previous week holds the older line
    await page.getByTestId("mx-prev").click();
    await expect(totals).toHaveAttribute("data-total", "6");
    await page.getByTestId("mx-today").click();
    await page.getByTestId("mx-period-month").click();
    await expect(page.getByTestId("mx-title")).not.toContainText("Week");
    expect(errors).toEqual([]);
  });
});
