/** Starts and refreshes the parts library with the server, not with the first search. */
export async function register() {
  // Next.js drops this block from the edge build only when it is written this way.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.VERCEL) return;
    const { catalog } = await import("@/lib/catalog/sync");
    catalog();
    setInterval(catalog, 3600_000).unref();
  }
}
