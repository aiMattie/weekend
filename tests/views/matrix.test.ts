import { describe, expect, it } from "vitest";
import type { ColumnDto, ItemDto } from "../../src/lib/board-types";
import { formatContext } from "../../src/lib/view-state";
import { parseDay } from "../../src/modules/views/lib/dates";
import { buildMatrix, formatAmount, periodBuckets, periodStart, rowOptions, stepPeriod } from "../../src/modules/views/lib/matrix";

const col = (id: string, type: string, settings: Record<string, unknown> = {}): ColumnDto => ({ id, boardId: "b", key: id, title: id, type, scope: "item", description: null, settings, position: 1, width: null });
const date = col("dt", "date");
const client = col("client", "board_relation");
const project = col("project", "board_relation");
const rel = (id: string, name: string) => ({ linkedPulseIds: [{ linkedPulseId: id }], items: [{ id, name, boardId: "x" }] });
const item = (id: string, values: Record<string, unknown>): ItemDto => ({ id, boardId: "b", groupId: "g", parentItemId: null, name: `line ${id}`, values, position: 1, creatorId: null, createdAt: "", updatedAt: "", subitemCount: 0, updateCount: 0 });
const items = [
  item("1", { dt: { date: "2026-11-02" }, dev: 2, pm: 1, client: rel("c1", "Acme"), project: rel("p1", "Website") }),
  item("2", { dt: { date: "2026-11-03" }, dev: 4, client: rel("c1", "Acme"), project: rel("p2", "App") }),
  item("3", { dt: { date: "2026-11-03" }, dev: 1.5, client: rel("c2", "Beta"), project: rel("p3", "Shop") }),
  item("4", { dt: { date: "2026-12-01" }, dev: 8, client: rel("c1", "Acme"), project: rel("p1", "Website") }),
  item("5", { dev: 3, client: rel("c1", "Acme") }),
  item("6", { dt: { date: "2026-11-04" }, dev: 2 }),
];
const ctx = formatContext([]);
const nov = periodStart("month", parseDay("2026-11-15")!);

describe("matrix periods", () => {
  it("buckets a month per day and a quarter per week", () => {
    expect(periodBuckets("month", nov)).toHaveLength(30);
    expect(periodBuckets("week", periodStart("week", nov))).toHaveLength(7);
    expect(periodBuckets("month", nov, false)).toHaveLength(21);
    const q = periodBuckets("quarter", periodStart("quarter", nov));
    expect(q[0].start).toBe(parseDay("2026-10-01"));
    expect(q[q.length - 1].end).toBe(parseDay("2026-12-31"));
  });

  it("steps months and weeks", () => {
    expect(stepPeriod("month", nov, 1)).toBe(parseDay("2026-12-01"));
    expect(stepPeriod("week", periodStart("week", nov), -1)).toBe(periodStart("week", nov) - 7);
  });
});

describe("buildMatrix", () => {
  const buckets = periodBuckets("month", nov);
  const day = (s: string) => buckets.findIndex((b) => b.start === parseDay(s));

  it("groups client > project > items and sums the value columns per day", () => {
    const m = buildMatrix({ items, dateCol: date, valueColumnIds: ["dev", "pm"], levels: [client, project], showItems: true, buckets, ctx });
    expect(m.rows.map((r) => [r.label, r.total])).toEqual([["Acme", 7], ["Beta", 1.5], ["-", 2]]);
    const acme = m.rows[0];
    expect(acme.children.map((c) => c.label)).toEqual(["App", "Website"]);
    expect(acme.children[1].children[0]).toMatchObject({ itemId: "1", label: "line 1", total: 3 });
    expect(acme.cells[day("2026-11-03")]).toBe(4);
    expect(m.colTotals[day("2026-11-03")]).toBe(5.5);
    expect(m.total).toBe(10.5);
  });

  it("hides items when showItems is off and filters per level", () => {
    const m = buildMatrix({ items, dateCol: date, valueColumnIds: ["dev"], levels: [client, project], showItems: false, buckets, ctx, filters: [["r:c1"]] });
    expect(m.rows.map((r) => r.label)).toEqual(["Acme"]);
    expect(m.rows[0].children.every((c) => c.children.length === 0)).toBe(true);
    expect(m.total).toBe(6);
  });

  it("counts items without value columns and lists filter options of the period", () => {
    const m = buildMatrix({ items, dateCol: date, valueColumnIds: [], levels: [project], showItems: false, buckets, ctx });
    expect(m.total).toBe(4);
    expect(rowOptions(items, date, [client, project], 0, buckets, ctx).map((o) => o.label)).toEqual(["Acme", "Beta", "-"]);
    expect(rowOptions(items, date, [client, project], 1, buckets, ctx, [["r:c1"]]).map((o) => o.label)).toEqual(["App", "Website"]);
  });

  it("formats amounts per locale and leaves zero empty", () => {
    expect(formatAmount("nl", 1.5)).toBe("1,5");
    expect(formatAmount("en", 2)).toBe("2");
    expect(formatAmount("nl", 0)).toBe("");
  });
});
