/**
 * PostgREST returns at most 1,000 rows per request and silently drops the rest.
 * Pages that can outgrow that use these helpers instead of a single query.
 */

// Must equal the project's PostgREST max_rows (Supabase default 1,000). A page
// shorter than PAGE is read as the last one, so a lower max_rows would cut data.
export const PAGE = 1000;

type Result<R> = PromiseLike<{ data: R[] | null; error: { message: string } | null }>;

/**
 * Runs `query(from, to)` page by page until a short page comes back.
 * The query must have a stable order (end with `.order("id")`), or rows can repeat or go missing between pages.
 */
export async function fetchAllPages<R>(query: (from: number, to: number) => Result<R>): Promise<R[]> {
  const rows: R[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/**
 * Runs `query(part)` for each slice of `ids` and joins the results.
 * A long `.in("id", ids)` list in one URL can pass the gateway's limit, so ids go in chunks.
 * Keep `size` small enough that one chunk cannot return more than 1,000 rows.
 */
export async function inChunks<R>(ids: string[], query: (part: string[]) => Result<R>, size = 150): Promise<R[]> {
  const unique = [...new Set(ids)];
  const parts: string[][] = [];
  for (let k = 0; k < unique.length; k += size) parts.push(unique.slice(k, k + size));
  const results = await Promise.all(parts.map(query));
  return results.flatMap(({ data, error }) => {
    if (error) throw new Error(error.message);
    return data ?? [];
  });
}

/**
 * fetchAllPages in the `{ data, error }` shape of a single query, so a page
 * can swap a capped query for a paged one without changing how it reads it.
 */
export async function allRows<R>(query: (from: number, to: number) => Result<R>): Promise<{ data: R[]; error: null }> {
  return { data: await fetchAllPages(query), error: null };
}
