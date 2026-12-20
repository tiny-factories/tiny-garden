import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
};

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-6 py-24">
      <h1 className="text-2xl font-medium text-neutral-900 dark:text-neutral-100">Page not found</h1>
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        This page doesn&apos;t exist, or it has moved.
      </p>
      <ul className="flex gap-4 text-sm">
        <li><Link href="/" className="underline underline-offset-4">Home</Link></li>
        <li><Link href="/templates" className="underline underline-offset-4">Templates</Link></li>
        <li><Link href="/docs" className="underline underline-offset-4">Docs</Link></li>
      </ul>
    </main>
  );
}
