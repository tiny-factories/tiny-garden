import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { loadPickableTemplates } from "@/lib/templates-manifest";
import { USER_CONTENT_IFRAME_SANDBOX } from "@/lib/user-content-headers";
import { APP_URL, pageMetadata } from "@/lib/seo";
import { DOCS_TEMPLATES } from "@/lib/docs-content";
import { JsonLd } from "@/components/json-ld";

export const dynamicParams = false;

export async function generateStaticParams() {
  const rows = await loadPickableTemplates();
  return rows.map((t) => ({ slug: t.id }));
}

async function getTemplate(slug: string) {
  const rows = await loadPickableTemplates();
  const t = rows.find((r) => r.id === slug);
  if (!t) return null;
  return { ...t, docs: DOCS_TEMPLATES.find((d) => d.id === slug) ?? null };
}

function describe(t: { name: string; description: string }): string {
  const base = t.description.trim().replace(/\.?$/, ".");
  return `${base} A free tiny.garden template for turning an Are.na channel into a website.`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const t = await getTemplate(slug);
  if (!t) return {};
  return pageMetadata({ title: `${t.name} template`, description: describe(t), path: `/templates/${t.id}` });
}

export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await getTemplate(slug);
  if (!t) notFound();
  const previewUrl = `/api/templates/preview?template=${t.id}`;

  return (
    <main className="min-h-screen w-full min-w-0 max-w-4xl mx-auto px-4 py-16 text-neutral-900 dark:text-neutral-100">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Templates", item: `${APP_URL}/templates` },
            { "@type": "ListItem", position: 2, name: t.name, item: `${APP_URL}/templates/${t.id}` },
          ],
        }}
      />
      <nav aria-label="Breadcrumb" className="mb-6 text-xs text-neutral-400 dark:text-neutral-500">
        <Link href="/templates" className="hover:text-neutral-700 dark:hover:text-neutral-300">
          Templates
        </Link>
        <span aria-hidden> / </span>
        <span>{t.name}</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8">
        <div className="max-w-xl">
          <h1 className="text-2xl font-medium tracking-tight text-neutral-950 dark:text-neutral-50">
            {t.name} template
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-3 leading-relaxed">{describe(t)}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link
            href={`/site/new?template=${t.id}`}
            className="inline-flex items-center whitespace-nowrap text-sm px-3 py-1.5 bg-neutral-900 text-white rounded hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-white transition-colors"
          >
            Use this template
          </Link>
          <a
            href={previewUrl}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 whitespace-nowrap text-sm px-3 py-1.5 border border-neutral-200 rounded hover:bg-neutral-50 transition-colors dark:hover:bg-neutral-800/80 dark:border-neutral-700"
          >
            Full preview
            <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden />
          </a>
        </div>
      </div>

      <div className="aspect-[16/10] overflow-hidden rounded border border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900">
        <iframe
          src={previewUrl}
          sandbox={USER_CONTENT_IFRAME_SANDBOX}
          loading="lazy"
          className="h-full w-full"
          title={`Live preview of the ${t.name} template`}
        />
      </div>

      <section className="mt-12 max-w-xl">
        <h2 className="text-sm font-medium text-neutral-950 dark:text-neutral-50">How your Are.na blocks appear</h2>
        {t.docs ? (
          <>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-3 leading-relaxed">{t.docs.summary}</p>
            <ul className="mt-4 space-y-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed list-disc pl-5">
              {t.docs.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-3 leading-relaxed">
            Every block in your channel (images, text, links, embeds and attachments) is laid out in channel order.
            See the <Link href="/docs" className="underline underline-offset-2">block reference</Link> for how each type renders.
          </p>
        )}
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-6 leading-relaxed">
          You can switch templates at any time from your site settings without changing anything on Are.na.
          For how each block type is read, see the{" "}
          <Link href="/docs#blocks" className="underline underline-offset-2">block reference</Link>.
        </p>
      </section>
    </main>
  );
}
