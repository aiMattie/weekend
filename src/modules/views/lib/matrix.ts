/**
 * Matrix view (timesheet): days or weeks across, rows grouped by up to two columns (e.g. client >
 * project) with the items (tickets / hour lines) underneath, cells = sum of number columns.
 * Pure: no React.
 */
import type { ColumnDto, ItemDto } from "@/lib/board-types";
import { bucketsFor } from "@/lib/view-state";
import type { FormatContext } from "@/server/columns/types";
import { relationIds, relationNames, type RelationValue } from "@/server/columns/relation-base";
import { addMonths, endOfMonth, isWeekend, rangeFromValue, startOfMonth, startOfQuarter, startOfWeek, type DayRange } from "./dates";

export type MatrixPeriod = "week" | "month" | "quarter";
export const MATRIX_PERIODS: readonly MatrixPeriod[] = ["week", "month", "quarter"];
/** Column types a matrix row can be grouped by. */
export const MATRIX_ROW_TYPES = ["board_relation", "status", "dropdown", "people", "tags", "text", "country"];
export const MATRIX_VALUE_TYPES = ["numbers", "formula"];
export const EMPTY_ROW = "__empty";

export interface MatrixNode {
  key: string;
  label: string;
  color?: string;
  /** set for item rows */
  itemId?: string;
  /** value per bucket, same order as the buckets */
  cells: number[];
  total: number;
  children: MatrixNode[];
}
export interface Matrix { rows: MatrixNode[]; colTotals: number[]; total: number }
export interface RowKey { key: string; label: string; color?: string }

/** First day of the period that contains `day`. */
export function periodStart(period: MatrixPeriod, day: number): number {
  if (period === "week") return startOfWeek(day);
  if (period === "month") return startOfMonth(day);
  return startOfQuarter(day);
}

/** Next/previous period start. */
export function stepPeriod(period: MatrixPeriod, start: number, dir: 1 | -1): number {
  if (period === "week") return start + dir * 7;
  return addMonths(start, dir * (period === "month" ? 1 : 3));
}

/** Last day of the period that starts at `start`. */
export function periodEnd(period: MatrixPeriod, start: number): number {
  if (period === "week") return start + 6;
  if (period === "month") return endOfMonth(start);
  return addMonths(start, 3) - 1;
}

/** Column buckets: one per day (week, month) or one per ISO week (quarter), clipped to the period. */
export function periodBuckets(period: MatrixPeriod, start: number, showWeekends = true): DayRange[] {
  const end = periodEnd(period, start);
  if (period === "quarter") {
    const out: DayRange[] = [];
    for (let w = startOfWeek(start); w <= end; w += 7) out.push({ start: Math.max(w, start), end: Math.min(w + 6, end) });
    return out;
  }
  const out: DayRange[] = [];
  for (let d = start; d <= end; d++) if (showWeekends || !isWeekend(d)) out.push({ start: d, end: d });
  return out;
}

/** Numeric value of one column value: numbers are stored as a number, formulas as `{ value }`. */
export function numberIn(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  if (v && typeof v === "object" && typeof (v as { value?: unknown }).value === "number") return (v as { value: number }).value;
  return 0;
}

/** Sum of the value columns of an item; without value columns every item counts as 1. */
export const itemAmount = (item: ItemDto, valueColumnIds: string[]): number =>
  valueColumnIds.length ? valueColumnIds.reduce((s, id) => s + numberIn(item.values[id]), 0) : 1;

/** Day the item is booked on (start of a timeline). */
export function itemDay(item: ItemDto, dateCol: ColumnDto): number | null {
  return rangeFromValue(dateCol.type, item.values[dateCol.id])?.start ?? null;
}

/** Row keys of an item for a grouping column. Linked items each get their own row (keyed by id). */
export function rowKeysFor(col: ColumnDto, item: ItemDto, ctx: FormatContext): RowKey[] {
  if (col.type === "board_relation") {
    const v = item.values[col.id] as RelationValue | null | undefined;
    const ids = relationIds(v);
    const names = relationNames(v);
    return ids.length ? ids.map((id, i) => ({ key: `r:${id}`, label: names[i] ?? id })) : [{ key: EMPTY_ROW, label: "-" }];
  }
  return bucketsFor(col, item, ctx).map((b) => ({ key: b.key === "__empty" ? EMPTY_ROW : b.key, label: b.label, color: b.color }));
}

export interface MatrixInput {
  items: ItemDto[];
  dateCol: ColumnDto;
  valueColumnIds: string[];
  /** grouping columns, outermost first (0-2) */
  levels: ColumnDto[];
  showItems: boolean;
  buckets: DayRange[];
  ctx: FormatContext;
  /** per level: allowed row keys (missing/empty = all) */
  filters?: (string[] | undefined)[];
}

const byLabel = (a: MatrixNode, b: MatrixNode) => {
  if (a.key === EMPTY_ROW) return 1;
  if (b.key === EMPTY_ROW) return -1;
  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });
};

/** Build the row tree with totals. Items without a date in the period and empty rows are left out. */
export function buildMatrix(input: MatrixInput): Matrix {
  const { items, dateCol, valueColumnIds, levels, showItems, buckets, ctx, filters = [] } = input;
  const n = buckets.length;
  const bucketOf = (day: number) => buckets.findIndex((b) => b.start <= day && day <= b.end);
  const root: MatrixNode = { key: "", label: "", cells: new Array(n).fill(0), total: 0, children: [] };
  const index = new Map<MatrixNode, Map<string, MatrixNode>>();
  const child = (parent: MatrixNode, k: RowKey & { itemId?: string }) => {
    let m = index.get(parent);
    if (!m) { m = new Map(); index.set(parent, m); }
    let node = m.get(k.key);
    if (!node) { node = { key: k.key, label: k.label, color: k.color, itemId: k.itemId, cells: new Array(n).fill(0), total: 0, children: [] }; m.set(k.key, node); parent.children.push(node); }
    return node;
  };
  const add = (node: MatrixNode, b: number, amount: number) => { node.cells[b] += amount; node.total += amount; };

  for (const item of items) {
    const day = itemDay(item, dateCol);
    if (day === null) continue;
    const b = bucketOf(day);
    if (b < 0) continue;
    const amount = itemAmount(item, valueColumnIds);
    if (!amount) continue;
    const keysPerLevel = levels.map((col, i) => {
      const keys = rowKeysFor(col, item, ctx);
      const allowed = filters[i];
      return allowed?.length ? keys.filter((k) => allowed.includes(k.key)) : keys;
    });
    if (keysPerLevel.some((ks) => !ks.length)) continue;
    add(root, b, amount);
    // every combination of row keys (multi-value columns put an item in several rows)
    let parents: MatrixNode[] = [root];
    for (const keys of keysPerLevel) {
      const next: MatrixNode[] = [];
      for (const p of parents) for (const k of keys) { const c = child(p, k); add(c, b, amount); next.push(c); }
      parents = next;
    }
    if (showItems || !levels.length) for (const p of parents) add(child(p, { key: `i:${item.id}`, label: item.name, itemId: item.id }), b, amount);
  }

  const sortTree = (node: MatrixNode) => { node.children.sort(byLabel); node.children.forEach(sortTree); };
  sortTree(root);
  return { rows: root.children, colTotals: root.cells, total: root.total };
}

/**
 * Options of the row filter of one level: distinct row keys among the items dated in the buckets
 * that pass the filters of the levels above it (picking a client narrows the project list).
 */
export function rowOptions(items: ItemDto[], dateCol: ColumnDto, levels: ColumnDto[], level: number, buckets: DayRange[], ctx: FormatContext, filters: (string[] | undefined)[] = []): RowKey[] {
  const first = buckets[0]?.start ?? 0;
  const last = buckets[buckets.length - 1]?.end ?? -1;
  const seen = new Map<string, RowKey>();
  for (const item of items) {
    const day = itemDay(item, dateCol);
    if (day === null || day < first || day > last) continue;
    const above = levels.slice(0, level).every((c, i) => !filters[i]?.length || rowKeysFor(c, item, ctx).some((k) => filters[i]!.includes(k.key)));
    if (!above) continue;
    for (const k of rowKeysFor(levels[level], item, ctx)) if (!seen.has(k.key)) seen.set(k.key, k);
  }
  return [...seen.values()].sort((a, b) => (a.key === EMPTY_ROW ? 1 : b.key === EMPTY_ROW ? -1 : a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })));
}

/** 1.5 -> "1,5" (nl) / "1.5" (en); 0 -> "". */
export const formatAmount = (locale: string, v: number): string =>
  (v ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Math.round(v * 100) / 100) : "");
