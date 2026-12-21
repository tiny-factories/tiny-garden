import { APP_URL, pageMetadata } from "@/lib/seo";
import { DOCS_BLOCK_TYPES, DOCS_TEMPLATES } from "@/lib/docs-content";
import { FAQ, HOW_IT_WORKS } from "@/lib/product-facts";
import { JsonLd } from "@/components/json-ld";
import Link from "next/link";

export const metadata = pageMetadata({
  title: "Docs: how tiny.garden works, FAQ and template reference",
  description:
    "How tiny.garden turns an Are.na channel into a website: the publishing flow, common questions, and how each block type renders in every template.",
  path: "/docs",
});

export default function DocsPage() {
  return (
    <main className="min-h-screen">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "TechArticle",
              headline: "How tiny.garden works",
              description: metadata.description,
              url: `${APP_URL}/docs`,
              publisher: { "@id": `${APP_URL}/#organization` },
            },
            {
              "@type": "FAQPage",
              mainEntity: FAQ.map((item) => ({
                "@type": "Question",
                name: item.q,
                acceptedAnswer: { "@type": "Answer", text: item.a },
              })),
            },
          ],
        }}
      />
      <section className="max-w-3xl mx-auto px-4 pt-16 pb-8">
        <p className="text-xs text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-3">
          Documentation
        </p>
        <h1 className="text-2xl font-medium tracking-tight text-neutral-950 dark:text-neutral-50">How tiny.garden works</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-6 max-w-lg leading-relaxed">
          When you publish a site, tiny.garden pulls every block from your Are.na channel,
          sorts it into one of five types, and your template decides how each one is laid
          out. Blocks appear in the same order as your channel.
        </p>
        <nav aria-label="On this page" className="mt-8 text-sm">
          <p className="text-xs text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-2">On this page</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {[
              ["#how-it-works", "How it works"],
              ["#faq", "Questions"],
              ["#blocks", "Block types"],
              ["#templates", "Templates"],
            ].map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="underline underline-offset-2 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-8 max-w-lg leading-relaxed">
          Templates are{" "}
          <a
            href="https://github.com/tiny-factories/tiny-garden/tree/main/templates"
            className="underline underline-offset-2 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
            target="_blank"
            rel="noopener noreferrer"
          >
            Handlebars partials
          </a>
          ; this page describes what visitors see in the browser.
        </p>
      </section>

      <section id="how-it-works" className="max-w-3xl mx-auto px-4 py-12 border-t border-neutral-100 dark:border-neutral-800">
        <h2 className="text-xs font-medium text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-6">
          How it works
        </h2>
        <ol className="space-y-6 list-decimal pl-5 max-w-lg">
          {HOW_IT_WORKS.map((step) => (
            <li key={step.title} className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              <span className="font-medium text-neutral-900 dark:text-neutral-100">{step.title}.</span>{" "}
              {step.body}
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="max-w-3xl mx-auto px-4 py-12 border-t border-neutral-100 dark:border-neutral-800">
        <h2 className="text-xs font-medium text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-6">
          Frequently asked questions
        </h2>
        <dl className="space-y-8 max-w-lg">
          {FAQ.map((item) => (
            <div key={item.q}>
              <dt className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{item.q}</dt>
              <dd className="text-sm text-neutral-500 dark:text-neutral-400 mt-2 leading-relaxed">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="blocks" className="max-w-3xl mx-auto px-4 py-12 border-t border-neutral-100 dark:border-neutral-800">
        <h2 className="text-xs font-medium text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-6">
          From Are.na to block types
        </h2>
        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <table className="w-full text-sm text-left border-collapse min-w-lg">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-700 text-neutral-400 dark:text-neutral-500 text-xs uppercase tracking-wider">
                <th className="py-2 pr-4 font-medium align-bottom">Are.na block</th>
                <th className="py-2 pr-4 font-medium align-bottom">Site type</th>
                <th className="py-2 font-medium align-bottom">What the template reads</th>
              </tr>
            </thead>
            <tbody className="text-neutral-600 dark:text-neutral-400">
              {DOCS_BLOCK_TYPES.map((row) => (
                <tr key={row.type} className="border-b border-neutral-100 dark:border-neutral-800">
                  <td className="py-3 pr-4 align-top text-neutral-900 dark:text-neutral-100">{row.arena}</td>
                  <td className="py-3 pr-4 align-top font-mono text-xs text-neutral-500 dark:text-neutral-400">
                    {row.type}
                  </td>
                  <td className="py-3 align-top leading-relaxed">{row.fields}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-6 leading-relaxed max-w-lg">
          Every block also carries metadata such as{" "}
          <span className="font-mono text-neutral-500 dark:text-neutral-400">id</span>,{" "}
          <span className="font-mono text-neutral-500 dark:text-neutral-400">position</span>,{" "}
          <span className="font-mono text-neutral-500 dark:text-neutral-400">created_at</span>, and a link back to
          Are.na. Templates use these fields only when they need them (for example, dates on
          Timeline, or comment count on Feature Requests).
        </p>
        <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-3 leading-relaxed max-w-lg">
          Attachments are labelled with the block&rsquo;s title or description first, then the file name
          (<span className="font-mono text-neutral-500 dark:text-neutral-400">attachment.display_name</span>).
          Images, GIFs, videos and PDFs get a preview; other files, such as 3D models (STL/OBJ) or archives,
          show a label and a download link
          (<span className="font-mono text-neutral-500 dark:text-neutral-400">attachment.kind</span>,{" "}
          <span className="font-mono text-neutral-500 dark:text-neutral-400">attachment.has_visual_preview</span>).
        </p>
      </section>

      <section id="templates" className="max-w-3xl mx-auto px-4 py-12 border-t border-neutral-100 dark:border-neutral-800">
        <h2 className="text-xs font-medium text-neutral-400 dark:text-neutral-500 uppercase tracking-wider mb-6">
          By template
        </h2>
        <ul className="space-y-12">
          {[...DOCS_TEMPLATES].sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
            <li key={t.id} id={`template-${t.id}`}>
              <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                <Link href={`/templates/${t.id}`} className="hover:underline underline-offset-2">
                  {t.name}
                </Link>
              </h3>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-2 leading-relaxed max-w-lg">
                {t.summary}
              </p>
              <ul className="mt-4 space-y-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-lg list-disc pl-5">
                {t.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      <section className="max-w-3xl mx-auto px-4 py-12 border-t border-neutral-100 dark:border-neutral-800 pb-20">
        <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
          <Link
            href="/"
            className="underline underline-offset-2 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            Home
          </Link>
          {" · "}
          <Link
            href="/about"
            className="underline underline-offset-2 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
          >
            About
          </Link>
        </p>
      </section>
    </main>
  );
}
