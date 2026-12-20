import { graphql } from "@octokit/graphql";

export type Gql = ReturnType<typeof graphql.defaults>;

export function client(): Gql {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    throw new Error(
      "Set GITHUB_TOKEN (in CI the workflow passes it automatically; locally try `GITHUB_TOKEN=$(gh auth token) npm run sync`).",
    );
  }
  return graphql.defaults({ headers: { authorization: `token ${token}` } });
}

export const RATE = `rateLimit { remaining cost resetAt }`;

let calls = 0;
let lastRemaining: number | null = null;

export function usage() {
  return { calls, lastRemaining };
}

// GraphQL with retries on GitHub's transient 5xx (common on heavy queries).
export async function runQuery<T = any>(gql: Gql, label: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const maxAttempts = 4;
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    try {
      calls++;
      const res: any = await gql(query, variables);
      if (res?.rateLimit) lastRemaining = res.rateLimit.remaining;
      if (process.env.DESK_VERBOSE) console.log(`  · ${label} ${Date.now() - t0}ms`);
      return res as T;
    } catch (e: any) {
      const status = e?.status ?? e?.response?.status;
      const retryable = status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt >= maxAttempts) throw e;
      const delay = 1000 * 2 ** (attempt - 1);
      console.warn(`  ! ${label} failed with ${status}, retrying in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

// Run tasks with at most `limit` in flight. GitHub's secondary rate limits
// punish bursts, so keep this small.
export async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

export const CONCURRENCY = 4;

// Every open PR or issue, with a few cheap fields (`extra`). Listing is cheap
// (100 per page); detail is fetched separately because cursor pages over full
// detail are slow.
export async function listOpen(
  gql: Gql,
  owner: string,
  name: string,
  connection: "pullRequests" | "issues",
  extra = "",
): Promise<any[]> {
  const q = `query($owner: String!, $name: String!, $cursor: String) { ${RATE}
    repository(owner: $owner, name: $name) {
      ${connection}(states: OPEN, first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { number ${extra} } }
    } }`;
  const out: any[] = [];
  let cursor: string | null = null;
  for (let p = 0; p < 100; p++) {
    const res: any = await runQuery(gql, `${owner}/${name} open ${connection} p${p}`, q, { owner, name, cursor });
    const page = res?.repository?.[connection];
    if (!page) throw new Error(`Repository ${owner}/${name} not found or not readable with this token`);
    for (const n of page.nodes ?? []) if (n?.number) out.push(n);
    if (!page.pageInfo?.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
  }
  return out;
}

export async function listOpenNumbers(gql: Gql, owner: string, name: string, connection: "pullRequests" | "issues"): Promise<number[]> {
  return (await listOpen(gql, owner, name, connection)).map((n) => n.number as number);
}

// Detail for many PRs, issues or discussions: aliased batches, a few in flight.
export async function fetchByNumber(
  gql: Gql,
  owner: string,
  name: string,
  numbers: number[],
  field: "pullRequest" | "issue" | "discussion",
  fields: string,
  label: string,
  batchSize: number,
): Promise<Map<number, any>> {
  const batches: number[][] = [];
  for (let i = 0; i < numbers.length; i += batchSize) batches.push(numbers.slice(i, i + batchSize));
  const out = new Map<number, any>();
  await pool(
    batches.map((chunk, b) => async () => {
      const body = chunk.map((n) => `p${Number(n)}: ${field}(number: ${Number(n)}) { ${fields} }`).join("\n");
      const q = `query($owner: String!, $name: String!) { ${RATE} repository(owner: $owner, name: $name) { ${body} } }`;
      const res: any = await runQuery(gql, `${owner}/${name} ${label} b${b}`, q, { owner, name });
      for (const n of chunk) {
        const node = res?.repository?.[`p${n}`];
        if (node) out.set(n, node);
      }
    }),
    CONCURRENCY,
  );
  return out;
}
