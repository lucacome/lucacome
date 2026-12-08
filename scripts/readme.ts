#!/usr/bin/env bun
/**
 * Renders README.md from the GitHub GraphQL API.
 * Usage: GH_TOKEN=$(gh auth token) bun scripts/readme.ts
 */
import { writeFile } from "node:fs/promises";

const LOGIN = "lucacome";
const NAME = "Luca";
const TAGS = [
  { label: "Go", color: "00ADD8", logo: "go", url: "https://go.dev" },
  { label: "Kubernetes", color: "326CE5", logo: "kubernetes", url: "https://kubernetes.io" },
  { label: "Docker", color: "2496ED", logo: "docker", url: "https://www.docker.com" },
  { label: "TypeScript", color: "3178C6", logo: "typescript", url: "https://www.typescriptlang.org" },
  { label: "GitHub Actions", color: "2088FF", logo: "githubactions", url: "https://github.com/features/actions" },
];
const SELF = `${LOGIN}/${LOGIN}`;
const WINDOW_DAYS = 90;
const TOKEN = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
if (!TOKEN) {
  console.error("GH_TOKEN (or GITHUB_TOKEN) is required");
  process.exit(1);
}

const HEADERS = {
  Authorization: `bearer ${TOKEN}`,
  "User-Agent": LOGIN,
  Accept: "application/vnd.github+json",
};

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  return json.data as T;
}

async function rest<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { ...HEADERS, "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!res.ok) throw new Error(`REST ${path}: HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

function humanize(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "1 week ago";
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 60) return "1 month ago";
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? "1 year ago" : `${years} years ago`;
}

const text = (s?: string | null, max = 110) => {
  const one = (s ?? "").replace(/\s+/g, " ").trim();
  let clipped = one;
  if (one.length > max) {
    const cut = one.slice(0, max);
    clipped = `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length).trimEnd()}…`;
  }
  return clipped.replace(/\|/g, "\\|");
};
const when = (iso?: string | null) => (iso ? ` <sub>· ${humanize(iso)}</sub>` : "");
const repoCode = (nameWithOwner: string, url: string) => `[\`${nameWithOwner}\`](${url})`;
const entry = (head: string, description?: string | null, date?: string | null) =>
  `- ${head}${text(description) ? ` — ${text(description)}` : ""}${when(date)}`;
const section = (title: string, lines: string[]) => (lines.length ? [`### ${title}`, "", ...lines, ""] : []);
const split = (nameWithOwner: string) => {
  const [owner, name] = nameWithOwner.split("/");
  return { owner, name };
};

type RepoRef = { nameWithOwner: string; url: string; description: string | null; isPrivate: boolean };

// --- profile -------------------------------------------------------------
const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();

const { user } = await gql<{
  user: {
    id: string;
    followers: { totalCount: number };
    contributionsCollection: {
      commitContributionsByRepository: { repository: RepoRef; contributions: { totalCount: number } }[];
    };
  };
}>(
  `query($login:String!, $from:DateTime!){
     user(login:$login){
       id
       followers{ totalCount }
       contributionsCollection(from:$from){
         commitContributionsByRepository(maxRepositories:100){
           repository{ nameWithOwner url description isPrivate }
           contributions{ totalCount }
         }
       }
     }
   }`,
  { login: LOGIN, from: since },
);

// --- pull requests: open or merged only, never closed-unmerged -----------
const { search: prSearch } = await gql<{
  search: {
    nodes: (
      | { title: string; url: string; updatedAt: string; state: string; mergedAt: string | null; repository: RepoRef }
      | {}
    )[];
  };
}>(
  `query($q:String!){
     search(query:$q, type:ISSUE, first:20){
       nodes{ ... on PullRequest { title url updatedAt state mergedAt repository { nameWithOwner url description isPrivate } } }
     }
   }`,
  { q: `author:${LOGIN} type:pr sort:updated-desc` },
);
const pullRequests = prSearch.nodes
  .filter((n): n is Exclude<typeof n, {}> => "url" in n)
  .filter((pr) => !pr.repository.isPrivate && pr.repository.nameWithOwner !== SELF)
  .filter((pr) => pr.state !== "CLOSED" || pr.mergedAt)
  .slice(0, 5);

// --- repos I work on, with my latest commit in each ----------------------
const worked = new Map<string, { repo: RepoRef; at: string | null }>();
for (const c of user.contributionsCollection.commitContributionsByRepository) {
  if (c.repository.isPrivate || c.repository.nameWithOwner === SELF) continue;
  worked.set(c.repository.nameWithOwner, { repo: c.repository, at: null });
}
for (const pr of pullRequests) {
  if (!worked.has(pr.repository.nameWithOwner)) {
    worked.set(pr.repository.nameWithOwner, { repo: pr.repository, at: null });
  }
}
const workedRepos = [...worked.values()].map((w) => w.repo);

const dateVars: Record<string, string> = { id: user.id };
const dateFields = workedRepos
  .map((r, i) => {
    const { owner, name } = split(r.nameWithOwner);
    dateVars[`o${i}`] = owner;
    dateVars[`n${i}`] = name;
    return `d${i}: repository(owner:$o${i}, name:$n${i}){
      defaultBranchRef{ target{ ... on Commit { history(author:{id:$id}, first:1){ nodes{ committedDate } } } } }
    }`;
  })
  .join("\n");

const dateData = await gql<Record<string, { defaultBranchRef: { target: { history: { nodes: { committedDate: string }[] } } | null } | null } | null>>(
  `query($id:ID!, ${workedRepos.map((_, i) => `$o${i}:String!, $n${i}:String!`).join(", ")}){
     ${dateFields}
   }`,
  dateVars,
);

const prDates = new Map(pullRequests.map((pr) => [pr.repository.nameWithOwner, pr.updatedAt]));
const lastCommit = new Map(
  workedRepos.map((repo, i) => [
    repo.nameWithOwner,
    dateData[`d${i}`]?.defaultBranchRef?.target?.history.nodes[0]?.committedDate ?? null,
  ]),
);
const workingOn = workedRepos
  .map((repo) => ({
    repo,
    at: lastCommit.get(repo.nameWithOwner) ?? prDates.get(repo.nameWithOwner) ?? null,
  }))
  .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
  .slice(0, 5);

// --- releases in the repos I work on -------------------------------------
const { user: owned } = await gql<{ user: { repositories: { nodes: RepoRef[] } } }>(
  `query($login:String!){
     user(login:$login){
       repositories(first:20, ownerAffiliations:[OWNER], isFork:false,
                    orderBy:{field:PUSHED_AT, direction:DESC}){
         nodes{ nameWithOwner url description isPrivate }
       }
     }
   }`,
  { login: LOGIN },
);

const mine = owned.repositories.nodes.filter((r) => !r.isPrivate && r.nameWithOwner !== SELF);
const ownedNames = new Set(mine.map((r) => r.nameWithOwner));
const contributed = workedRepos.filter((r) => !ownedNames.has(r.nameWithOwner));
const candidates = [...new Set([...mine.map((r) => r.nameWithOwner), ...contributed.map((r) => r.nameWithOwner), ...pullRequests.map((pr) => pr.repository.nameWithOwner)])].slice(0, 30);

type ReleaseNode = {
  tagName: string;
  url: string;
  publishedAt: string | null;
  isDraft: boolean;
  isPrerelease: boolean;
};

const releaseVars: Record<string, string> = {};
const releaseFields = candidates
  .map((nameWithOwner, i) => {
    const { owner, name } = split(nameWithOwner);
    releaseVars[`o${i}`] = owner;
    releaseVars[`n${i}`] = name;
    return `r${i}: repository(owner:$o${i}, name:$n${i}){
      nameWithOwner
      releases(first:10, orderBy:{field:CREATED_AT, direction:DESC}){
        nodes{ tagName url publishedAt isDraft isPrerelease }
      }
    }`;
  })
  .join("\n");

const releaseData = await gql<Record<string, { nameWithOwner: string; releases: { nodes: ReleaseNode[] } } | null>>(
  `query(${candidates.map((_, i) => `$o${i}:String!, $n${i}:String!`).join(", ")}){
     ${releaseFields}
   }`,
  releaseVars,
);

const usable = (rel: ReleaseNode) => Boolean(rel.publishedAt) && !rel.isDraft && !rel.isPrerelease;
const byRepo = new Map(
  Object.values(releaseData)
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => [r.nameWithOwner, r.releases.nodes.filter(usable)]),
);

// A release in someone else's repo only counts if it shipped my work: the
// oldest release published after my newest commit there. Assumes the release
// branch includes the default branch.
const newestFor = (repo: string, rels: ReleaseNode[]) => {
  const mine = lastCommit.get(repo);
  if (!mine) return undefined;
  return rels.filter((r) => Date.parse(r.publishedAt!) >= Date.parse(mine)).at(-1);
};

const releases = [...byRepo]
  .map(([repo, rels]) => {
    const rel = ownedNames.has(repo) ? rels[0] : newestFor(repo, rels);
    return rel ? { repo, rel } : undefined;
  })
  .filter((r): r is { repo: string; rel: ReleaseNode } => Boolean(r))
  .sort((a, b) => (b.rel.publishedAt ?? "").localeCompare(a.rel.publishedAt ?? ""));

const latestReleases = releases.slice(0, 5);

// --- projects, stars, followers -----------------------------------------
const { user: extras } = await gql<{
  user: {
    repositories: { nodes: (RepoRef & { createdAt: string })[] };
    repositoriesContributedTo: { nodes: (RepoRef & { stargazerCount: number })[] };
    starredRepositories: { edges: { starredAt: string; node: RepoRef }[] };
  };
}>(
  `query($login:String!){
     user(login:$login){
       repositories(first:20, ownerAffiliations:[OWNER], isFork:false,
                    orderBy:{field:CREATED_AT, direction:DESC}){
         nodes{ nameWithOwner url description isPrivate createdAt }
       }
       repositoriesContributedTo(first:20, includeUserRepositories:false,
                                 contributionTypes:[COMMIT, PULL_REQUEST],
                                 orderBy:{field:STARGAZERS, direction:DESC}){
         nodes{ nameWithOwner url description isPrivate stargazerCount }
       }
       starredRepositories(first:5, orderBy:{field:STARRED_AT, direction:DESC}){
         edges{ starredAt node{ nameWithOwner url description } }
       }
     }
   }`,
  { login: LOGIN },
);

// REST lists followers oldest -> newest; newest live on the last page.
const lastPage = Math.max(1, Math.ceil(user.followers.totalCount / 100));
const followers = (
  await rest<{ login: string; html_url: string }[]>(`/users/${LOGIN}/followers?per_page=100&page=${lastPage}`)
)
  .slice(-23)
  .reverse();

const stars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);
const popular = extras.repositoriesContributedTo.nodes
  .filter((r) => !r.isPrivate && r.nameWithOwner !== SELF)
  .sort((a, b) => b.stargazerCount - a.stargazerCount)
  .slice(0, 5);

// --- render --------------------------------------------------------------
const out = [
  `<div align="center">`,
  "",
  `## Hi there 👋 I'm ${NAME}`,
  "",
  TAGS.map(
    (t) =>
      `[![${t.label}](https://img.shields.io/badge/${encodeURIComponent(t.label)}-${t.color}?style=flat-square${t.logo ? `&logo=${t.logo}&logoColor=white` : ""})](${t.url})`,
  ).join("\n"),
  "",
  "",
  `</div>`,
  "",
  ...section(
    "👷 What I'm working on",
    workingOn.map((w) => entry(repoCode(w.repo.nameWithOwner, w.repo.url), w.repo.description, w.at)),
  ),
  ...section(
    "🔨 Recent pull requests",
    pullRequests.map((pr) => `- [${text(pr.title, 90)}](${pr.url}) — ${repoCode(pr.repository.nameWithOwner, pr.repository.url)}${when(pr.updatedAt)}`),
  ),
  ...section(
    "🔭 Latest releases I contributed to",
    latestReleases.map(({ repo, rel }) => `- [\`${rel.tagName}\`](${rel.url}) — ${repoCode(repo, `https://github.com/${repo}`)}${when(rel.publishedAt)}`),
  ),
  ...section(
    "🌟 Popular projects I've contributed to",
    popular.map((r) => entry(repoCode(r.nameWithOwner, r.url), r.description, null) + ` <sub>· ⭐ ${stars(r.stargazerCount)}</sub>`),
  ),
  ...section(
    "🌱 Latest projects",
    extras.repositories.nodes
      .filter((r) => !r.isPrivate)
      .slice(0, 5)
      .map((r) => entry(repoCode(r.nameWithOwner, r.url), r.description, r.createdAt)),
  ),
  ...section(
    "⭐ Recent stars",
    extras.starredRepositories.edges.map((e) => entry(repoCode(e.node.nameWithOwner, e.node.url), e.node.description, e.starredAt)),
  ),
  ...section("👯 Recent followers", [
    followers
      // 23 avatars + word-spaces fill the 846px profile column
      .map((f) => `<a href="${f.html_url}" title="${f.login}"><img src="https://github.com/${f.login}.png?size=96" width="32" height="32" alt="${f.login}"></a>`)
      .join(" "),
    "",
  ]),
  `<div align="center">`,
  "",
  `Previously at [@nginx](https://github.com/nginx) — if my work is useful to you, you can buy me a coffee ☕`,
  "",
  `[![Buy me a coffee](https://img.shields.io/badge/buy%20me%20a%20coffee-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://www.buymeacoffee.com/${LOGIN})`,
  "",
  `![profile views](https://visitor-badge.laobi.icu/badge?page_id=${LOGIN}.visitor-badge)`,
  "",
  `</div>`,
];

await writeFile("README.md", out.join("\n").replace(/\n{3,}/g, "\n\n") + "\n");
console.log(`README.md updated (${workingOn.length} repos in progress, ${latestReleases.length} releases)`);
