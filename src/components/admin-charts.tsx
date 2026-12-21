import type { ReactNode } from "react";

// Simple SVG sparkline bar chart
export function BarChart({
  data,
  height = 64,
  color = "#1a1a1a",
}: {
  data: number[];
  height?: number;
  color?: string;
}) {
  const max = Math.max(...data, 1);
  const barWidth = 100 / data.length;

  return (
    <svg
      viewBox={`0 0 100 ${height}`}
      className="w-full"
      style={{ height }}
      preserveAspectRatio="none"
    >
      {data.map((value, i) => {
        const barHeight = (value / max) * (height - 2);
        return (
          <rect
            key={i}
            x={i * barWidth + barWidth * 0.15}
            y={height - barHeight}
            width={barWidth * 0.7}
            height={barHeight}
            fill={color}
            opacity={value > 0 ? 0.8 : 0.1}
            rx={1}
          />
        );
      })}
    </svg>
  );
}

export function Sparkline({
  data,
  height = 48,
  color = "#1a1a1a",
}: {
  data: number[];
  height?: number;
  color?: string;
}) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 100;
      const y = height - (v / max) * (height - 4) - 2;
      return `${x},${y}`;
    })
    .join(" ");

  const areaPoints = `0,${height} ${points} 100,${height}`;

  return (
    <svg
      viewBox={`0 0 100 ${height}`}
      className="w-full"
      style={{ height }}
      preserveAspectRatio="none"
    >
      <polygon points={areaPoints} fill={color} opacity={0.08} />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Compact donut for free vs paid plan counts; uses conic-gradient (no chart deps). */
export function PlanDonut({ free, pro }: { free: number; pro: number }) {
  const total = free + pro;
  const freeDeg = total > 0 ? (free / total) * 360 : 0;

  return (
    <div className="relative h-14 w-14 shrink-0" aria-hidden>
      <div
        className="absolute inset-0 rounded-full"
        style={
          total === 0
            ? { background: "rgb(245 245 245)" }
            : {
                background: `conic-gradient(from -90deg, rgb(229 229 229) 0deg ${freeDeg}deg, rgb(38 38 38) ${freeDeg}deg 360deg)`,
              }
        }
      />
      <div className="absolute inset-[22%] rounded-full bg-white dark:bg-neutral-900" />
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  chart,
}: {
  label: string;
  value: string | number;
  sub?: string;
  chart?: ReactNode;
}) {
  return (
    <div className="p-4 border border-neutral-100 rounded dark:border-neutral-800">
      <p className="text-xs text-neutral-400 dark:text-neutral-500">{label}</p>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p className="text-2xl font-medium mt-1 whitespace-nowrap">{value}</p>
        {sub && <span className="text-xs text-neutral-400 dark:text-neutral-500">{sub}</span>}
      </div>
      {chart && <div className="mt-3">{chart}</div>}
    </div>
  );
}
