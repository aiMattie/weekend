import type { ViewTypeDefinition } from "./types";

/** settings: see src/modules/views/lib/settings.ts (VIEW_FIELDS.matrix) */
export const matrixView: ViewTypeDefinition = {
  type: "matrix",
  label: "Matrix",
  icon: "Table",
  description: "Timesheet matrix: dates across, rows per project with its items, cells sum a number column",
  defaultSettings: () => ({ dateColumnId: "", valueColumnIds: [], groupColumnId: "none", rowColumnId: "", showItems: true, period: "month", showWeekends: true }),
};
