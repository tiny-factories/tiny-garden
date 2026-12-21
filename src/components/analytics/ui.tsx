import type { ReactNode } from "react";

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs text-neutral-400 dark:text-neutral-500">{children}</p>
  );
}

export function ErrorNote({ error }: { error: string }) {
  return (
    <p className="rounded border border-red-100 px-4 py-3 text-sm text-red-600 dark:border-red-900/50 dark:text-red-400">
      Couldn&apos;t load this: {error}
    </p>
  );
}

/** Card for a source that isn't set up (e.g. no Umami login on this server). */
export function NotSetUp({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded border border-dashed border-neutral-200 px-4 py-6 text-sm dark:border-neutral-700">
      <p className="font-medium">{title}</p>
      <div className="mt-1 text-neutral-500 dark:text-neutral-400">
        {children}
      </div>
    </div>
  );
}

export function SectionTitle({
  title,
  note,
}: {
  title: string;
  note?: ReactNode;
}) {
  return (
    <div className="mb-3 mt-10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 first:mt-0">
      <h2 className="text-sm font-medium">{title}</h2>
      {note && (
        <div className="text-xs text-neutral-400 dark:text-neutral-500">
          {note}
        </div>
      )}
    </div>
  );
}

export function Table({
  head,
  rows,
  empty,
}: {
  head: string[];
  rows: ReactNode[][];
  empty: string;
}) {
  return (
    <div className="overflow-x-auto rounded border border-neutral-100 dark:border-neutral-800">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-100 bg-neutral-50 text-left text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            {head.map((h, i) => (
              <th
                key={h}
                className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={head.length}
                className="px-3 py-3 text-neutral-400 dark:text-neutral-500"
              >
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr
                key={i}
                className="border-b border-neutral-50 last:border-0 dark:border-neutral-800/50"
              >
                {r.map((c, j) => (
                  <td
                    key={j}
                    className={`px-3 py-2 ${j > 0 ? "whitespace-nowrap text-right tabular-nums" : ""}`}
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export const TILE_GRID = "grid grid-cols-2 gap-4 sm:grid-cols-4";
export const LINK =
  "underline underline-offset-2 hover:text-neutral-600 dark:hover:text-neutral-300";
