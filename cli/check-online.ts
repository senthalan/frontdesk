// `npm run check-config -- --online`: checks the config against GitHub, so a
// misspelt label, issue type, project field or category is reported instead
// of quietly showing up as "unclassified" or an empty tab. Needs a token
// (GITHUB_TOKEN). Everything it finds is a warning: the desk still works, it
// just won't match what was meant.

import type { DeskConfig } from "../src/core/config";
import { client, runQuery } from "./github";

type Repo = {
  ok: boolean;
  labels: Set<string>;
  types: Set<string> | null; // null: couldn't read issue types
  categories: Set<string>;
};

const lower = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));

async function readRepo(gql: ReturnType<typeof client>, repo: string): Promise<Repo> {
  const [owner, name] = repo.split("/");
  const labels: string[] = [];
  let cursor: string | null = null;
  let categories: string[] = [];
  try {
    for (let page = 0; page < 10; page++) {
      const res: any = await runQuery(gql, `${repo} labels`, `query($owner: String!, $name: String!, $cursor: String) {
        repository(owner: $owner, name: $name) {
          labels(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { name } }
          discussionCategories(first: 50) { nodes { name } }
        } }`, { owner, name, cursor });
      const r = res?.repository;
      if (!r) return { ok: false, labels: new Set(), types: null, categories: new Set() };
      labels.push(...r.labels.nodes.map((l: any) => l.name));
      categories = r.discussionCategories.nodes.map((c: any) => c.name);
      if (!r.labels.pageInfo.hasNextPage) break;
      cursor = r.labels.pageInfo.endCursor;
    }
  } catch {
    return { ok: false, labels: new Set(), types: null, categories: new Set() };
  }
  let types: Set<string> | null = null;
  try {
    const res: any = await runQuery(gql, `${repo} issue types`, `query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) { issueTypes(first: 50) { nodes { name } } } }`, { owner, name });
    types = lower((res?.repository?.issueTypes?.nodes ?? []).map((t: any) => t.name));
  } catch {
    types = null;
  }
  return { ok: true, labels: lower(labels), types, categories: new Set(categories) };
}

export async function checkOnline(config: DeskConfig): Promise<string[]> {
  const gql = client();
  const warn: string[] = [];
  const repos = new Map<string, Repo>();
  for (const r of config.repos) {
    const info = await readRepo(gql, r);
    repos.set(r, info);
    if (!info.ok) warn.push(`repos: ${r} not found, or this token can't read it`);
  }
  const readable = [...repos.values()].filter((r) => r.ok);
  const anyLabel = (l: string) =>
    readable.some((r) => (l.endsWith("/") ? [...r.labels].some((x) => x.startsWith(l.toLowerCase())) : r.labels.has(l.toLowerCase())));
  const anyType = (t: string) => readable.some((r) => r.types?.has(t.toLowerCase()));
  const typesKnown = readable.some((r) => r.types);

  if (config.issues) {
    for (const k of config.issues.kinds) {
      for (const l of k.labels) if (!anyLabel(l)) warn.push(`issues.kinds "${k.key}": no repo has the label "${l}"`);
      if (typesKnown) for (const t of k.types) if (!anyType(t)) warn.push(`issues.kinds "${k.key}": no repo has the issue type "${t}"`);
    }
    for (const l of [...config.issues.labels.closeReason, ...config.issues.labels.highlight]) {
      if (!anyLabel(l)) warn.push(`issues.labels: no repo has a label ${l.endsWith("/") ? "starting with" : "named"} "${l}"`);
    }
    const defaultOwner = config.repos[0].split("/")[0];
    for (const [name, p] of Object.entries(config.issues.projects)) {
      const owner = p.owner ?? defaultOwner;
      let project: any = null;
      try {
        const res: any = await runQuery(gql, `project ${owner}#${p.number}`, `query($owner: String!, $number: Int!) {
          repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) {
            title public fields(first: 50) { nodes { ... on ProjectV2SingleSelectField { name options { name } } } }
          } } } }`, { owner, number: p.number });
        project = res?.repositoryOwner?.projectV2;
      } catch {}
      if (!project) {
        warn.push(`issues.projects.${name}: ${owner}#${p.number} not found, or this token can't read it (the built-in Actions token can't read organization projects)`);
        continue;
      }
      if (!project.public) warn.push(`issues.projects.${name}: "${project.title}" is private; the sync will refuse it`);
      const fields = new Map<string, string[]>(
        (project.fields?.nodes ?? []).filter((f: any) => f?.name).map((f: any) => [f.name, (f.options ?? []).map((o: any) => o.name)]),
      );
      for (const f of [p.statusField, ...p.fields]) {
        if (!fields.has(f)) warn.push(`issues.projects.${name}: "${project.title}" has no single-select field "${f}"`);
      }
      const values = new Set([...fields.values()].flat());
      for (const v of p.rejectedValues) if (!values.has(v)) warn.push(`issues.projects.${name}: no field of "${project.title}" has the value "${v}"`);
    }
  }

  if (config.discussions) {
    for (const c of Object.keys(config.discussions.categories)) {
      if (!readable.some((r) => r.categories.has(c))) warn.push(`discussions.categories: no repo has the category "${c}"`);
    }
  }
  return warn;
}
