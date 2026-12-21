"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Monthly charts for Admin → Analytics. One axis per chart, thin columns with a 4px rounded
 * data end, 2px lines, a legend for two or more series, a hover tooltip per month, and a
 * table view for every chart (colors come from `.viz-root` in globals.css).
 */

export type SeriesColor = 1 | 2 | 3;
export type ChartSeries = {
  key: string;
  label: string;
  values: (number | null)[];
  color: SeriesColor;
};

const color = (c: SeriesColor) => `var(--viz-${c})`;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-03" → "Mar", or "Mar 2026" with the year. */
export function monthLabel(key: string, withYear = false): string {
  const [y, m] = key.split("-").map(Number);
  return withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
}

/** Round an axis maximum up to 1, 2, 2.5 or 5 × 10^n. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    if (max <= f * p + 1e-9) return f * p;
  return 10 * p;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Legend({
  series,
}: {
  series: Pick<ChartSeries, "label" | "color">[];
}) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
      {series.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 rounded-sm"
            style={{ background: color(s.color) }}
            aria-hidden
          />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Monthly chart: columns (one series), grouped columns, stacked columns, or lines. The last
 * month is the month so far when `partialLast` is set; the axis marks it with an asterisk.
 */
export function MonthlyChart({
  months,
  series,
  mode = "columns",
  format,
  axisFormat = format,
  height = 180,
  partialLast = true,
  ariaLabel,
}: {
  months: string[];
  series: ChartSeries[];
  mode?: "columns" | "stacked" | "lines";
  format: (n: number) => string;
  axisFormat?: (n: number) => string;
  height?: number;
  partialLast?: boolean;
  ariaLabel: string;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();

  const n = months.length;
  const axisW = 44;
  const top = 8;
  const bottom = 22;
  const plotW = Math.max(0, width - axisW);
  const plotH = height - top - bottom;
  const band = n ? plotW / n : 0;

  const totals = months.map((_, i) =>
    mode === "stacked"
      ? series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)
      : Math.max(0, ...series.map((s) => s.values[i] ?? 0)),
  );
  const max = niceMax(Math.max(0, ...totals));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];

  // Columns: at most 24px each, the rest of the band is air; grouped columns touch with a 2px gap.
  const groups = mode === "columns" ? series.length : 1;
  const colW = Math.min(
    24,
    Math.max(2, (band * 0.7 - (groups - 1) * 2) / groups),
  );
  const groupW = colW * groups + (groups - 1) * 2;

  const yearLabel = (i: number) => i === 0 || months[i].endsWith("-01");
  const labelEvery = band < 30 ? Math.ceil(30 / Math.max(band, 1)) : 1;

  return (
    <div className="viz-root relative" ref={wrapRef}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="block overflow-visible"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={axisW}
                x2={width}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--viz-grid)"
                strokeWidth={1}
              />
              <text
                x={axisW - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-neutral-400 text-[10px] tabular-nums dark:fill-neutral-500"
              >
                {axisFormat(t)}
              </text>
            </g>
          ))}

          {mode !== "lines" &&
            months.map((m, i) => {
              const x0 = axisW + i * band + (band - groupW) / 2;
              if (mode === "stacked") {
                let acc = 0;
                const segs = series.map((s) => {
                  const v = s.values[i] ?? 0;
                  const seg = { s, from: acc, to: acc + v };
                  acc += v;
                  return seg;
                });
                const visible = segs.filter((g) => g.to > g.from);
                return (
                  <g
                    key={m}
                    opacity={active == null || active === i ? 1 : 0.55}
                  >
                    {visible.map((g, j) => {
                      const isTop = j === visible.length - 1;
                      const yTop = y(g.to);
                      // 2px surface gap between stacked segments.
                      const h = Math.max(0, y(g.from) - yTop - (j > 0 ? 2 : 0));
                      return (
                        <Column
                          key={g.s.key}
                          x={x0}
                          y={yTop}
                          w={colW}
                          h={h}
                          fill={color(g.s.color)}
                          rounded={isTop}
                        />
                      );
                    })}
                  </g>
                );
              }
              return (
                <g key={m} opacity={active == null || active === i ? 1 : 0.55}>
                  {series.map((s, j) => {
                    const v = s.values[i] ?? 0;
                    const h = (v / max) * plotH;
                    return (
                      <Column
                        key={s.key}
                        x={x0 + j * (colW + 2)}
                        y={top + plotH - h}
                        w={colW}
                        h={h}
                        fill={color(s.color)}
                        rounded
                      />
                    );
                  })}
                </g>
              );
            })}

          {mode === "lines" &&
            series.map((s) => {
              const pts = s.values
                .map((v, i) =>
                  v == null
                    ? null
                    : ([axisW + i * band + band / 2, y(v)] as const),
                )
                .filter((p): p is readonly [number, number] => p != null);
              if (!pts.length) return null;
              const last = pts[pts.length - 1];
              return (
                <g key={s.key}>
                  <polyline
                    points={pts.map((p) => p.join(",")).join(" ")}
                    fill="none"
                    stroke={color(s.color)}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={last[0]}
                    cy={last[1]}
                    r={4}
                    fill={color(s.color)}
                    stroke="var(--viz-surface)"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

          {mode === "lines" && active != null && (
            <line
              x1={axisW + active * band + band / 2}
              x2={axisW + active * band + band / 2}
              y1={top}
              y2={top + plotH}
              stroke="currentColor"
              strokeWidth={1}
              className="text-neutral-300 dark:text-neutral-600"
            />
          )}

          {months.map((m, i) =>
            i % labelEvery === 0 || i === n - 1 ? (
              <text
                key={m}
                x={axisW + i * band + band / 2}
                y={height - 6}
                textAnchor="middle"
                className="fill-neutral-400 text-[10px] dark:fill-neutral-500"
              >
                {yearLabel(i) && band >= 40
                  ? monthLabel(m, true)
                  : monthLabel(m)}
                {partialLast && i === n - 1 ? "*" : ""}
              </text>
            ) : null,
          )}

          {/* Hit targets: the whole month band, larger than the marks. */}
          {months.map((m, i) => (
            <rect
              key={m}
              x={axisW + i * band}
              y={top}
              width={band}
              height={plotH}
              fill="transparent"
              tabIndex={0}
              aria-describedby={active === i ? tipId : undefined}
              aria-label={`${monthLabel(m, true)}: ${series
                .map(
                  (s) =>
                    `${s.label} ${s.values[i] == null ? "no data" : format(s.values[i]!)}`,
                )
                .join(", ")}`}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="outline-none"
            />
          ))}
        </svg>
      )}
      {width === 0 && <div style={{ height }} />}
      {active != null && width > 0 && (
        <div
          id={tipId}
          role="tooltip"
          className="pointer-events-none absolute z-10 min-w-32 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
          // Beside the hovered month, never on top of it: right of it in the left half, left of it otherwise.
          style={{
            ...(axisW + active * band + band / 2 < width / 2
              ? { left: axisW + active * band + band / 2 + groupW / 2 + 10 }
              : { right: width - (axisW + active * band + band / 2) + groupW / 2 + 10 }),
            top: 0,
          }}
        >
          <p className="mb-1 text-neutral-500 dark:text-neutral-400">
            {monthLabel(months[active], true)}
            {partialLast && active === n - 1 ? " (so far)" : ""}
          </p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center gap-1.5">
              {series.length > 1 && (
                <span
                  className="inline-block h-2 w-2 rounded-sm"
                  style={{ background: color(s.color) }}
                  aria-hidden
                />
              )}
              <span className="font-medium tabular-nums">
                {s.values[active] == null ? "—" : format(s.values[active]!)}
              </span>
              <span className="text-neutral-500 dark:text-neutral-400">
                {s.label}
              </span>
            </p>
          ))}
          {mode === "stacked" && series.length > 1 && (
            <p className="mt-1 border-t border-neutral-100 pt-1 dark:border-neutral-800">
              <span className="font-medium tabular-nums">
                {format(totals[active])}
              </span>{" "}
              <span className="text-neutral-500 dark:text-neutral-400">
                total
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** A column: 4px rounded data end, square at the baseline. */
function Column({
  x,
  y,
  w,
  h,
  fill,
  rounded,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  rounded: boolean;
}) {
  if (h <= 0) return null;
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  const d = r
    ? `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
    : `M${x},${y + h} V${y} H${x + w} V${y + h} Z`;
  return <path d={d} fill={fill} />;
}

/** Table view of a monthly chart (newest first), behind a toggle. */
export function ChartTable({
  months,
  series,
  format,
  partialLast = true,
}: {
  months: string[];
  series: ChartSeries[];
  format: (n: number) => string;
  partialLast?: boolean;
}) {
  const rows = months.map((m, i) => ({ m, i })).reverse();
  return (
    <details className="group mt-2 text-xs">
      <summary className="cursor-pointer select-none text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300">
        <span className="group-open:hidden">Show table</span>
        <span className="hidden group-open:inline">Hide table</span>
      </summary>
      <div className="mt-2 overflow-x-auto rounded border border-neutral-100 dark:border-neutral-800">
        <table className="w-full">
          <thead>
            <tr className="border-b border-neutral-100 bg-neutral-50 text-left text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
              <th className="px-3 py-1.5 font-medium">Month</th>
              {series.map((s) => (
                <th key={s.key} className="px-3 py-1.5 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, i }) => (
              <tr
                key={m}
                className="border-b border-neutral-50 last:border-0 dark:border-neutral-800/50"
              >
                <td className="px-3 py-1.5">
                  {monthLabel(m, true)}
                  {partialLast && i === months.length - 1 ? " (so far)" : ""}
                </td>
                {series.map((s) => (
                  <td
                    key={s.key}
                    className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums"
                  >
                    {s.values[i] == null ? "—" : format(s.values[i]!)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Titled chart card: heading, optional note, legend, chart, table toggle, footnote. */
export function ChartCard({
  title,
  note,
  months,
  series,
  mode,
  format,
  axisFormat,
  footnote,
  partialLast = true,
}: {
  title: string;
  note?: ReactNode;
  months: string[];
  series: ChartSeries[];
  mode?: "columns" | "stacked" | "lines";
  format: (n: number) => string;
  axisFormat?: (n: number) => string;
  footnote?: ReactNode;
  partialLast?: boolean;
}) {
  return (
    <section className="viz-root rounded border border-neutral-100 p-4 dark:border-neutral-800">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-medium">{title}</h3>
        {note && (
          <p className="text-xs text-neutral-400 dark:text-neutral-500">
            {note}
          </p>
        )}
      </div>
      {series.length > 1 && (
        <div className="mb-3">
          <Legend series={series} />
        </div>
      )}
      <MonthlyChart
        months={months}
        series={series}
        mode={mode}
        format={format}
        axisFormat={axisFormat}
        partialLast={partialLast}
        ariaLabel={`${title}, by month`}
      />
      {footnote && (
        <p className="mt-2 text-xs text-neutral-400 dark:text-neutral-500">
          {footnote}
        </p>
      )}
      <ChartTable
        months={months}
        series={series}
        format={format}
        partialLast={partialLast}
      />
    </section>
  );
}

/** Small trend line for a stat tile (one series, no axis). */
function TileSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const h = 32;
  const max = Math.max(...values, 1);
  const pts = values
    .map(
      (v, i) =>
        `${(i / (values.length - 1)) * 100},${h - 3 - (v / max) * (h - 6)}`,
    )
    .join(" ");
  return (
    <svg
      viewBox={`0 0 100 ${h}`}
      preserveAspectRatio="none"
      className="viz-root mt-3 block h-8 w-full"
      aria-hidden
    >
      <polyline
        points={pts}
        fill="none"
        stroke="var(--viz-1)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Overview tile: label, headline value, one line of context, optional trend, links to its tab. */
export function TrendTile({
  label,
  value,
  sub,
  trend,
  href,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  trend?: number[];
  href?: string;
}) {
  const body = (
    <>
      <p className="text-xs text-neutral-400 dark:text-neutral-500">{label}</p>
      <p className="mt-1 whitespace-nowrap text-2xl font-medium">{value}</p>
      {sub && (
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {sub}
        </p>
      )}
      {trend && <TileSparkline values={trend} />}
    </>
  );
  const cls =
    "block rounded border border-neutral-100 p-4 dark:border-neutral-800";
  return href ? (
    <Link
      href={href}
      className={`${cls} transition-colors hover:border-neutral-300 dark:hover:border-neutral-600`}
    >
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
