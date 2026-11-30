import { useEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";

export interface TableResizeController {
  tableRef: (element: HTMLTableElement | null) => void;
  tableStyle: CSSProperties | undefined;
  colgroup: ReactNode;
  startColumnResize: (index: number, event: ReactPointerEvent<HTMLElement>) => void;
  startRowResize: (key: string | number, event: ReactPointerEvent<HTMLElement>) => void;
  rowStyle: (key: string | number) => CSSProperties | undefined;
  rowClassName: (key: string | number) => string;
}

/**
 * Column widths and row heights for a table. Widths are initialized from the
 * rendered header cells on the first drag so the table does not jump.
 */
export function useResizableTable(
  columnCount: number,
  resetKey = "",
): TableResizeController {
  const [columnWidths, setColumnWidths] = useState<number[] | null>(null);
  const [rowHeights, setRowHeights] = useState<Record<string, number>>({});
  const tableElement = useRef<HTMLTableElement | null>(null);
  const cleanupDrag = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanupDrag.current?.();
    },
    [],
  );

  useEffect(() => {
    setColumnWidths(null);
    setRowHeights({});
  }, [columnCount, resetKey]);

  const beginDrag = (
    event: ReactPointerEvent<HTMLElement>,
    cursor: "col-resize" | "row-resize",
    onMove: (moveEvent: PointerEvent) => void,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    cleanupDrag.current?.();
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = cursor;
    document.body.style.userSelect = "none";

    const finish = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      if (cleanupDrag.current === finish) cleanupDrag.current = null;
    };

    cleanupDrag.current = finish;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
  };

  const startColumnResize = (index: number, event: ReactPointerEvent<HTMLElement>) => {
    const table = tableElement.current;
    if (!table) return;
    const headers = Array.from(table.querySelectorAll("thead th")) as HTMLElement[];
    const widths = headers.map((header) => header.getBoundingClientRect().width);
    if (widths.length === 0) return;
    const startX = event.clientX;
    const startWidth = widths[index] ?? 120;
    setColumnWidths(widths);

    beginDrag(event, "col-resize", (moveEvent) => {
      const next = widths.slice();
      next[index] = Math.max(48, startWidth + (moveEvent.clientX - startX));
      setColumnWidths(next);
    });
  };

  const startRowResize = (
    key: string | number,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    const row = event.currentTarget.closest("tr");
    if (!row) return;
    const startY = event.clientY;
    const startHeight = row.getBoundingClientRect().height;
    beginDrag(event, "row-resize", (moveEvent) => {
      const height = Math.max(28, startHeight + (moveEvent.clientY - startY));
      setRowHeights((current) => ({ ...current, [String(key)]: height }));
    });
  };

  const activeWidths =
    columnWidths && columnWidths.length === columnCount ? columnWidths : null;
  const widthSum = activeWidths?.reduce((total, width) => total + width, 0);
  const tableStyle: CSSProperties | undefined = activeWidths
    ? {
        tableLayout: "fixed",
        width: `${Math.max(1, widthSum ?? 0)}px`,
      }
    : undefined;
  const colgroup = activeWidths ? (
    <colgroup>
      {activeWidths.map((width, index) => (
        <col key={index} style={{ width: `${width}px` }} />
      ))}
    </colgroup>
  ) : null;

  return {
    tableRef: (element) => {
      tableElement.current = element;
    },
    tableStyle,
    colgroup,
    startColumnResize,
    startRowResize,
    rowStyle: (key) => {
      const height = rowHeights[String(key)];
      return height
        ? ({ "--row-height": `${height}px` } as CSSProperties)
        : undefined;
    },
    rowClassName: (key) => (rowHeights[String(key)] ? "row-sized" : ""),
  };
}

export function ColumnResizeHandle({
  index,
  onStart,
}: {
  index: number;
  onStart: TableResizeController["startColumnResize"];
}) {
  return (
    <span
      className="col-resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize column"
      title="Drag to resize this column"
      onPointerDown={(event) => onStart(index, event)}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

export function RowResizeHandle({
  rowKey,
  onStart,
}: {
  rowKey: string | number;
  onStart: TableResizeController["startRowResize"];
}) {
  return (
    <span
      className="row-resize-handle"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize row"
      title="Drag to resize this row"
      onPointerDown={(event) => onStart(rowKey, event)}
      onClick={(event) => event.stopPropagation()}
    />
  );
}
