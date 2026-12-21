import { APP_URL } from "@/lib/seo";
import { FAQ, HOW_IT_WORKS, PRODUCT_SUMMARY } from "@/lib/product-facts";
import { DOCS_BLOCK_TYPES, DOCS_TEMPLATES } from "@/lib/docs-content";
import { loadPickableTemplates } from "@/lib/templates-manifest";

/** https://llmstxt.org — short product summary + links. */
export function appLlmsTxt(): string {
  return `# tiny.garden

> ${PRODUCT_SUMMARY}

## How it works

${HOW_IT_WORKS.map((s, i) => `${i + 1}. **${s.title}.** ${s.body}`).join("\n")}

## Docs

- [How it works, FAQ and block reference](${APP_URL}/docs): the publishing flow and how each Are.na block type renders
- [Templates](${APP_URL}/templates): every site template, rendered live from a real Are.na channel
- [Command-line tool](${APP_URL}/cli): create sites and trigger rebuilds from a terminal
- [About](${APP_URL}/about): why tiny.garden exists and who makes it

## Optional

- [Full text for LLMs](${APP_URL}/llms-full.txt): FAQ, template list and block reference in one file
- [Source code](https://github.com/tiny-factories/tiny-garden)
`;
}

export async function appLlmsFullTxt(): Promise<string> {
  const templates = await loadPickableTemplates();
  const notes = new Map(DOCS_TEMPLATES.map((t) => [t.id, t]));
  return `${appLlmsTxt()}
## Frequently asked questions

${FAQ.map((f) => `### ${f.q}\n\n${f.a}`).join("\n\n")}

## Templates

${templates
  .map((t) => {
    const doc = notes.get(t.id);
    const extra = doc ? `\n\n${doc.summary}\n\n${doc.notes.map((n) => `- ${n}`).join("\n")}` : "";
    return `### [${t.name}](${APP_URL}/templates/${t.id}) (\`${t.id}\`)\n\n${t.description}${extra}`;
  })
  .join("\n\n")}

## Are.na block types

${DOCS_BLOCK_TYPES.map((b) => `- **${b.type}** (Are.na ${b.arena}): ${b.fields}`).join("\n")}
`;
}
