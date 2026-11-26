"use client";

import { Icon } from "@vibe/core";
import { DropdownChevronDown, DropdownChevronLeft, DropdownChevronRight } from "@vibe/icons";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useT } from "@/lib/i18n/client";
import type { ColumnDto } from "@/lib/board-types";
import { formatContext } from "@/lib/view-state";
import { formatDay, isoWeek, isWeekend, todayDay, type DayRange } from "@/modules/views/lib/dates";
import { formatMonthTitle, formatShort, formatWeekTitle, weekdayNames } from "@/modules/views/lib/format";
import { buildMatrix, formatAmount, MATRIX_PERIODS, MATRIX_ROW_TYPES, MATRIX_VALUE_TYPES, periodBuckets, periodEnd, periodStart, rowOptions, stepPeriod, type MatrixNode, type MatrixPeriod, type RowKey } from "@/modules/views/lib/matrix";
import { bool, oneOf, pickColumn, resolveColumn, strList } from "@/modules/views/lib/settings";
import { EmptyConfig } from "@/modules/views/ui/empty-config";
import { useViewSettings } from "@/modules/views/ui/use-view-settings";
import { useVisibleItems } from "@/modules/views/ui/use-visible-items";
import { ViewFrame } from "@/modules/views/ui/view-frame";
import frame from "@/modules/views/ui/views.module.css";
import styles from "@/modules/views/ui/matrix.module.css";
import type { ViewProps } from "./types";

/** Timesheet matrix: dates across; rows = group column > row column > items; cells sum number columns. */
export function MatrixView(props: ViewProps) {
  const { board, view, viewState, actions, onOpenItem, canEditStructure } = props;
  const t = useT();
  const locale = useLocale();
  const { settings, patch } = useViewSettings(view, actions, canEditStructure);
  const items = useVisibleItems(board, viewState);
  const dateCol = resolveColumn(board.columns, settings.dateColumnId, ["date", "timeline"]);
  const groupCol = resolveColumn(board.columns, settings.groupColumnId, MATRIX_ROW_TYPES, false);
  const rowCol = resolveColumn(board.columns, settings.rowColumnId, MATRIX_ROW_TYPES);
  const levels = useMemo(() => [groupCol, rowCol].filter((c, i, a): c is ColumnDto => !!c && a.findIndex((x) => x?.id === c.id) === i), [groupCol, rowCol]);
  const valueIds = useMemo(() => {
    const picked = strList(settings.valueColumnIds).map((id) => pickColumn(board.columns, id, MATRIX_VALUE_TYPES)).filter((c): c is ColumnDto => !!c);
    const cols = picked.length ? picked : [resolveColumn(board.columns, "", ["numbers"])].filter((c): c is ColumnDto => !!c);
    return cols.map((c) => c.id);
  }, [settings.valueColumnIds, board.columns]);
  const period = oneOf<MatrixPeriod>(settings.period, MATRIX_PERIODS, "month");
  const showItems = bool(settings.showItems, true);
  const showWeekends = bool(settings.showWeekends, true);

  const [start, setStart] = useState(() => periodStart(period, todayDay()));
  const [seenPeriod, setSeenPeriod] = useState(period);
  if (seenPeriod !== period) { setSeenPeriod(period); setStart(periodStart(period, start)); }
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const ctx = useMemo(() => formatContext(board.users), [board.users]);
  const buckets = useMemo(() => periodBuckets(period, start, showWeekends), [period, start, showWeekends]);
  const matrix = useMemo(() => (dateCol ? buildMatrix({ items, dateCol, valueColumnIds: valueIds, levels, showItems, buckets, ctx, filters: levels.map((c) => filters[c.id]) }) : null), [items, dateCol, valueIds, levels, showItems, buckets, ctx, filters]);
  const options = useMemo(() => (dateCol ? levels.map((c, i) => ({ col: c, opts: rowOptions(items, dateCol, levels, i, buckets, ctx, levels.map((l) => filters[l.id])) })) : []), [items, dateCol, levels, buckets, ctx, filters]);
  // keep today's column in view when the period (or the board) changes
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wrap = wrapRef.current;
    const cell = wrap?.querySelector<HTMLElement>("thead th[data-today]");
    if (!wrap) return;
    // today plus a few days after it end up just left of the sticky total column
    wrap.scrollLeft = cell ? Math.max(0, cell.offsetLeft + cell.offsetWidth * 4 - (wrap.clientWidth - 80)) : 0;
  }, [start, period, showWeekends, !!dateCol]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = todayDay();
  const end = periodEnd(period, start);
  const title = period === "month" ? formatMonthTitle(locale, start)
    : period === "week" ? `${t("vw.mx.week", { n: isoWeek(start + 3) })} · ${formatWeekTitle(locale, start, end)}`
      : `Q${Math.floor(new Date(start * 86_400_000).getUTCMonth() / 3) + 1} ${new Date(start * 86_400_000).getUTCFullYear()}`;
  const groupPaths = useMemo(() => {
    const out: string[] = [];
    const walk = (nodes: MatrixNode[], path: string) => nodes.forEach((n) => { if (!n.itemId && n.children.length) { out.push(`${path}/${n.key}`); walk(n.children, `${path}/${n.key}`); } });
    walk(matrix?.rows ?? [], "");
    return out;
  }, [matrix]);
  const toggle = (path: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  const allCollapsed = groupPaths.length > 0 && groupPaths.every((p) => collapsed.has(p));

  const controls = (
    <>
      <button type="button" className={frame.navBtn} onClick={() => setStart(periodStart(period, today))} data-testid="mx-today">{t("vw.cal.today")}</button>
      <button type="button" className={frame.navBtn} onClick={() => setStart(stepPeriod(period, start, -1))} aria-label={t("vw.prev")} data-testid="mx-prev"><Icon icon={DropdownChevronLeft} size={16} ignoreFocusStyle /></button>
      <button type="button" className={frame.navBtn} onClick={() => setStart(stepPeriod(period, start, 1))} aria-label={t("vw.next")} data-testid="mx-next"><Icon icon={DropdownChevronRight} size={16} ignoreFocusStyle /></button>
      <span className={frame.periodTitle} data-testid="mx-title">{title}</span>
      <div className={frame.segmented} role="group">
        {MATRIX_PERIODS.map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => patch({ period: p })} data-testid={`mx-period-${p}`}>{t(`vw.zoom.${p}`)}</button>)}
      </div>
      {options.map(({ col, opts }) => (
        <RowFilter key={col.id} col={col} options={opts} selected={filters[col.id] ?? []} onChange={(keys) => setFilters((f) => ({ ...f, [col.id]: keys }))} />
      ))}
      {levels.length ? (
        <label className={styles.toggle}>
          <input type="checkbox" checked={showItems} onChange={(e) => patch({ showItems: e.target.checked })} data-testid="mx-show-items" />
          {t("vw.mx.items")}
        </label>
      ) : null}
      {groupPaths.length ? (
        <button type="button" className={frame.navBtn} onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groupPaths))} data-testid="mx-collapse-all">
          {t(allCollapsed ? "vw.mx.expandAll" : "vw.mx.collapseAll")}
        </button>
      ) : null}
    </>
  );

  const weekdays = weekdayNames(locale);
  const head = (b: DayRange) => (period === "quarter"
    ? <><span className={styles.headSub}>W{isoWeek(b.start + 3)}</span><span>{formatShort(locale, b.start)}</span></>
    : <><span className={styles.headSub}>{weekdays[((b.start + 3) % 7 + 7) % 7]}</span><span>{new Date(b.start * 86_400_000).getUTCDate()}</span></>);
  const cellClass = (b: DayRange) => [b.start <= today && today <= b.end ? styles.today : "", period !== "quarter" && isWeekend(b.start) ? styles.weekend : ""].join(" ");

  const renderNodes = (nodes: MatrixNode[], depth: number, path: string): React.ReactNode => nodes.map((n) => {
    const p = `${path}/${n.key}`;
    const isGroup = !n.itemId;
    const open = isGroup && !collapsed.has(p);
    return (
      <Fragment key={p}>
        <tr className={isGroup ? (depth === 0 ? styles.rowTop : styles.rowGroup) : styles.rowItem} data-testid={isGroup ? "mx-row" : "mx-item"} data-depth={depth} data-label={n.label} data-total={n.total}>
          <th scope="row" className={styles.label} style={{ paddingLeft: 10 + depth * 18 }}>
            {isGroup ? (
              <button type="button" className={styles.labelBtn} onClick={() => toggle(p)} aria-expanded={open} title={n.label}>
                <Icon icon={open ? DropdownChevronDown : DropdownChevronRight} size={14} ignoreFocusStyle />
                {n.color ? <i className={styles.dot} style={{ background: n.color }} /> : null}
                <span className={styles.labelText}>{n.label}</span>
              </button>
            ) : (
              <button type="button" className={`${styles.labelBtn} ${styles.itemBtn}`} onClick={() => onOpenItem(n.itemId!)} title={n.label} data-item-id={n.itemId}>
                <span className={styles.labelText}>{n.label}</span>
              </button>
            )}
          </th>
          {n.cells.map((v, i) => <td key={buckets[i].start} className={cellClass(buckets[i])} data-day={formatDay(buckets[i].start)}>{formatAmount(locale, v)}</td>)}
          <td className={styles.totalCell}>{formatAmount(locale, n.total)}</td>
        </tr>
        {open ? renderNodes(n.children, depth + 1, p) : null}
      </Fragment>
    );
  });

  return (
    <ViewFrame props={props} settings={settings} patch={patch} controls={controls} testId="matrix-view">
      {!dateCol ? (
        <EmptyConfig messageKey="vw.mx.needDate" createType="date" createTitle="Date" canCreate={canEditStructure} onCreate={() => void actions.createColumn({ title: "Date", type: "date" })} />
      ) : (
        <div className={styles.wrap} ref={wrapRef}>
          <table className={styles.table} data-testid="mx-table">
            <thead>
              <tr>
                <th className={`${styles.label} ${styles.corner}`}>{levels.map((c) => c.title).join(" › ") || t("vw.mx.row")}</th>
                {buckets.map((b) => <th key={b.start} className={`${styles.head} ${cellClass(b)}`} title={formatDay(b.start)} data-today={b.start <= today && today <= b.end ? "" : undefined}>{head(b)}</th>)}
                <th className={`${styles.head} ${styles.totalCell}`}>{t("vw.mx.total")}</th>
              </tr>
            </thead>
            <tbody>
              {matrix && matrix.rows.length ? renderNodes(matrix.rows, 0, "") : (
                <tr><td colSpan={buckets.length + 2} className={styles.empty} data-testid="mx-empty">{t("vw.mx.empty")}</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr data-testid="mx-totals" data-total={matrix?.total ?? 0}>
                <th scope="row" className={styles.label}>{t("vw.mx.total")}</th>
                {(matrix?.colTotals ?? []).map((v, i) => <td key={buckets[i].start} className={cellClass(buckets[i])}>{formatAmount(locale, v)}</td>)}
                <td className={styles.totalCell}>{formatAmount(locale, matrix?.total ?? 0)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </ViewFrame>
  );
}

/** "Klant: Alle ▾" button with a checkbox list of the row values in the period. */
function RowFilter({ col, options, selected, onChange }: { col: ColumnDto; options: RowKey[]; selected: string[]; onChange: (keys: string[]) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const label = !selected.length ? t("vw.mx.all") : selected.length === 1 ? options.find((o) => o.key === selected[0])?.label ?? t("vw.mx.count", { n: 1 }) : t("vw.mx.count", { n: selected.length });
  return (
    <div className={styles.filter} ref={ref}>
      <button type="button" className={`${frame.navBtn} ${selected.length ? styles.filterActive : ""}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid={`mx-filter-${col.key}`}>
        {col.title}: {label}
        <Icon icon={DropdownChevronDown} size={14} ignoreFocusStyle />
      </button>
      {open ? (
        <div className={styles.popover} role="dialog" data-testid="mx-filter-popover">
          {options.map((o) => (
            <label key={o.key} className={styles.option}>
              <input type="checkbox" checked={selected.includes(o.key)} onChange={() => onChange(selected.includes(o.key) ? selected.filter((k) => k !== o.key) : [...selected, o.key])} data-testid="mx-filter-option" data-label={o.label} />
              <span className={styles.labelText}>{o.label}</span>
            </label>
          ))}
          {!options.length ? <span className={frame.muted}>{t("vw.mx.empty")}</span> : null}
          {selected.length ? <button type="button" className={styles.clear} onClick={() => onChange([])}>{t("vw.mx.clear")}</button> : null}
        </div>
      ) : null}
    </div>
  );
}
