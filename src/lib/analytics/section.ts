/** One part of an analytics response: data, or the error that part hit (the rest still renders). */
export type Section<T> = { ok: true; data: T } | { ok: false; error: string };

export async function settle<T>(
  p: Promise<T>,
  label: string,
): Promise<Section<T>> {
  try {
    return { ok: true, data: await p };
  } catch (e) {
    console.error(`admin/analytics ${label}:`, e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Failed to load",
    };
  }
}
