import { appLlmsFullTxt } from "@/lib/llms-txt";

export const dynamic = "force-static";

export async function GET() {
  return new Response(await appLlmsFullTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
