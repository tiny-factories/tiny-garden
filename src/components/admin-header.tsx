import Link from "next/link";
import type { ReactNode } from "react";

const SECTIONS = [
  { id: "sites", label: "Sites", href: "/admin" },
  { id: "analytics", label: "Analytics", href: "/admin/analytics" },
] as const;

/** "Admin" title plus the Sites / Analytics switch shared by the admin pages. */
export function AdminHeader({
  current,
  children,
}: {
  current: (typeof SECTIONS)[number]["id"];
  /** Extra links shown after the switch (e.g. "All sites"). */
  children?: ReactNode;
}) {
  return (
    <div className="mb-8 flex min-h-7 flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-lg font-medium">Admin</h1>
      <nav
        aria-label="Admin sections"
        className="inline-flex rounded-md border border-neutral-200 p-0.5 text-xs font-medium dark:border-neutral-700"
      >
        {SECTIONS.map((s) => {
          const active = s.id === current;
          return (
            <Link
              key={s.id}
              href={s.href}
              aria-current={active ? "page" : undefined}
              className={`rounded px-3 py-1 transition-colors ${
                active
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              {s.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}

/** Same footprint as AdminHeader, for loading skeletons. */
export function AdminHeaderSkeleton({ extra = false }: { extra?: boolean }) {
  return (
    <div className="mb-8 flex min-h-7 flex-wrap items-center gap-x-4 gap-y-2">
      <div className="h-7 w-16 rounded-md bg-neutral-200 dark:bg-neutral-800" />
      <div className="h-[30px] w-[8.5rem] rounded-md border border-neutral-200 dark:border-neutral-700" />
      {extra && <div className="h-4 w-14 rounded bg-neutral-100 dark:bg-neutral-800" />}
    </div>
  );
}
