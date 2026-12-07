"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { shortDate, usd } from "@/lib/format";
import { GROUP_STYLE, isGroup } from "@/lib/groups";

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type Column = {
  key: string;
  label: string;
  type?: "text" | "money" | "number" | "date" | "group" | "bool" | "long" | "pct" | "link";
  /** For a link column: the words on the link. The cell holds the address. */
  linkLabel?: string;
  /** Offer a drop-down filter of this column's values. */
  filter?: boolean;
  /** Show the column total in the footer. */
  total?: boolean;
};

function display(col: Column, v: Cell): string {
  if (v === null || v === "") return "";
  switch (col.type) {
    case "money":
      return usd(Number(v));
    case "date":
      return shortDate(String(v));
    case "bool":
      return v ? "Yes" : "";
    case "pct":
      return `${Number(v).toFixed(0)}%`;
    case "group":
      return isGroup(String(v)) ? GROUP_STYLE[v as keyof typeof GROUP_STYLE].label : String(v);
    default:
      return String(v);
  }
}

function compare(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null || a === "") return 1;
  if (b === null || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), "en", { numeric: true });
}

const NUMERIC = new Set(["money", "number", "pct"]);

export function DataTable({
  columns,
  rows,
  defaultSort,
  pageSize = 50,
  exportName,
  search = true,
  empty = "No rows.",
}: {
  columns: Column[];
  rows: Row[];
  defaultSort?: { key: string; dir: "asc" | "desc" };
  pageSize?: number;
  exportName?: string;
  search?: boolean;
  empty?: string;
}) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const [query, setQuery] = useState("");
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);

  const filterCols = columns.filter((c) => c.filter);
  const options = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const c of filterCols) {
      out[c.key] = [...new Set(rows.map((r) => display(c, r[c.key])).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "en", { numeric: true }),
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = rows.filter((r) => {
      for (const c of filterCols) {
        const want = picks[c.key];
        if (want && display(c, r[c.key]) !== want) return false;
      }
      if (!q) return true;
      return columns.some((c) => display(c, r[c.key]).toLowerCase().includes(q));
    });
    if (sort) {
      const dir = sort.dir === "asc" ? 1 : -1;
      out = [...out].sort((a, b) => {
        const av = a[sort.key];
        const bv = b[sort.key];
        // Empty values stay last whichever way the column is sorted.
        if (av === null || av === "") return bv === null || bv === "" ? 0 : 1;
        if (bv === null || bv === "") return -1;
        return compare(av, bv) * dir;
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, query, picks, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * pageSize, current * pageSize + pageSize);
  const filtered = shown.length !== rows.length;

  function toggleSort(key: string, numeric: boolean) {
    setPage(0);
    setSort((s) => (s?.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: numeric ? "desc" : "asc" }));
  }

  function exportCsv() {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [
      columns.map((c) => esc(c.label)).join(","),
      ...shown.map((r) => columns.map((c) => esc(c.type === "money" || c.type === "number" ? String(r[c.key] ?? "") : display(c, r[c.key]))).join(",")),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportName ?? "export"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const control = "h-8 rounded-md border border-rule bg-surface px-2 text-[13px]";

  return (
    <div className="rounded-lg border border-rule bg-surface">
      {(search || filterCols.length > 0 || exportName) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-rule px-3 py-2">
          {search && (
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Filter rows"
              aria-label="Filter rows"
              className={`${control} w-48`}
            />
          )}
          {filterCols.map((c) => (
            <select
              key={c.key}
              value={picks[c.key] ?? ""}
              onChange={(e) => {
                setPicks((p) => ({ ...p, [c.key]: e.target.value }));
                setPage(0);
              }}
              aria-label={`Filter by ${c.label}`}
              className={control}
            >
              <option value="">{c.label}: all</option>
              {options[c.key].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ))}
          {filtered && (
            <button
              onClick={() => {
                setQuery("");
                setPicks({});
                setPage(0);
              }}
              className="h-8 px-2 text-[13px] text-accent"
            >
              Clear filters
            </button>
          )}
          <span className="ml-auto text-[13px] text-muted">
            {filtered ? `${shown.length} of ${rows.length} rows` : `${rows.length} rows`}
          </span>
          {exportName && (
            <button onClick={exportCsv} className={`${control} font-medium`}>
              Export CSV
            </button>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-rule bg-bg/60">
              {columns.map((c) => {
                const numeric = NUMERIC.has(c.type ?? "");
                const active = sort?.key === c.key;
                return (
                  <th
                    key={c.key}
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
                    className={`whitespace-nowrap px-3 py-2 font-medium text-muted ${numeric ? "text-right" : ""}`}
                  >
                    <button onClick={() => toggleSort(c.key, numeric)} className="inline-flex items-center gap-1 hover:text-ink">
                      {c.label}
                      <span aria-hidden className={active ? "text-ink" : "text-faint"}>
                        {active ? (sort!.dir === "asc" ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6 text-center text-muted">
                  {rows.length === 0 ? empty : "No rows match these filters."}
                </td>
              </tr>
            )}
            {visible.map((r, i) => (
              <tr key={i} className="border-b border-rule/70 align-top last:border-b-0 hover:bg-bg/50">
                {columns.map((c) => {
                  const v = r[c.key];
                  const numeric = NUMERIC.has(c.type ?? "");
                  if (c.type === "group" && v && isGroup(String(v))) {
                    const g = GROUP_STYLE[v as keyof typeof GROUP_STYLE];
                    return (
                      <td key={c.key} className="whitespace-nowrap px-3 py-2">
                        <Link href={`/group/${v}`} className="inline-flex items-center gap-2 font-medium hover:underline">
                          <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-sm ${g.bg}`} />
                          {g.label}
                        </Link>
                      </td>
                    );
                  }
                  if (c.type === "link") {
                    return (
                      <td key={c.key} className="whitespace-nowrap px-3 py-1.5">
                        {v && (
                          <Link
                            href={String(v)}
                            className="inline-flex h-7 items-center rounded-md bg-ink px-2.5 text-[12px] font-medium text-surface hover:opacity-90"
                          >
                            {c.linkLabel ?? "Open"}
                          </Link>
                        )}
                      </td>
                    );
                  }
                  return (
                    <td
                      key={c.key}
                      className={`px-3 py-2 ${numeric ? "whitespace-nowrap text-right" : ""} ${
                        c.type === "long" ? "min-w-[22rem] max-w-[34rem]" : c.type === "text" || !c.type ? "whitespace-nowrap" : "whitespace-nowrap"
                      } ${c.type === "money" ? "font-medium" : ""}`}
                    >
                      {display(c, v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {columns.some((c) => c.total) && shown.length > 0 && (
            <tfoot>
              <tr className="border-t border-rule bg-bg/60 font-medium">
                {columns.map((c, i) => (
                  <td key={c.key} className={`px-3 py-2 ${NUMERIC.has(c.type ?? "") ? "text-right" : ""}`}>
                    {c.total
                      ? display(c, shown.reduce((a, r) => a + Number(r[c.key] ?? 0), 0))
                      : i === 0
                        ? filtered
                          ? "Total, filtered"
                          : "Total"
                        : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-rule px-3 py-2 text-[13px] text-muted">
          <span>
            {current * pageSize + 1} to {Math.min(shown.length, (current + 1) * pageSize)} of {shown.length}
          </span>
          <span className="flex gap-2">
            <button disabled={current === 0} onClick={() => setPage(current - 1)} className={`${control} disabled:opacity-40`}>
              Previous
            </button>
            <button disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className={`${control} disabled:opacity-40`}>
              Next
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
