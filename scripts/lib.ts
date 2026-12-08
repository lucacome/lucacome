/**
 * Pure helpers for scripts/readme.ts, kept separate so `bun test` can import them.
 */

export function humanize(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "1 week ago";
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 60) return "1 month ago";
  if (days < 360) return `${Math.floor(days / 30)} months ago`;
  const years = Math.max(1, Math.floor(days / 365));
  return years === 1 ? "1 year ago" : `${years} years ago`;
}

export const text = (s?: string | null, max = 110) => {
  const one = (s ?? "").replace(/\s+/g, " ").trim();
  let clipped = one;
  if (one.length > max) {
    const cut = one.slice(0, max);
    clipped = `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length).trimEnd()}…`;
  }
  // Third-party repo descriptions and PR titles must not inject markdown links.
  return clipped.replace(/[\\[\]<>]/g, (c) => `\\${c}`);
};

export const when = (iso?: string | null) => (iso ? ` <sub>· ${humanize(iso)}</sub>` : "");

export const repoCode = (nameWithOwner: string, url: string) => `[\`${nameWithOwner}\`](${url})`;

export const entry = (head: string, description?: string | null, date?: string | null) => {
  const d = text(description);
  return `- ${head}${d ? ` — ${d}` : ""}${when(date)}`;
};

export const section = (title: string, lines: string[]) => (lines.length ? [`### ${title}`, "", ...lines, ""] : []);

export const split = (nameWithOwner: string) => {
  const [owner, name] = nameWithOwner.split("/");
  return { owner, name };
};

export const stars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);

// A release in someone else's repo only counts if it shipped my work: the
// oldest release published after my newest commit there. Assumes the release
// branch includes the default branch.
export const newestFor = <T extends { publishedAt: string | null }>(rels: T[], mine: string | undefined) => {
  if (!mine) return undefined;
  return rels.filter((r) => Date.parse(r.publishedAt!) >= Date.parse(mine)).at(-1);
};
