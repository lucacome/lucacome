import { expect, test } from "bun:test";
import { humanize, newestFor, text } from "./lib.ts";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

test("humanize buckets", () => {
  expect(humanize(ago(0))).toBe("today");
  expect(humanize(ago(1))).toBe("1 day ago");
  expect(humanize(ago(3))).toBe("3 days ago");
  expect(humanize(ago(7))).toBe("1 week ago");
  expect(humanize(ago(21))).toBe("3 weeks ago");
  expect(humanize(ago(45))).toBe("1 month ago");
  expect(humanize(ago(120))).toBe("4 months ago");
  expect(humanize(ago(360))).toBe("1 year ago");
  expect(humanize(ago(800))).toBe("2 years ago");
});

test("text collapses, clips and escapes markdown", () => {
  expect(text(undefined)).toBe("");
  expect(text("a  b\n c")).toBe("a b c");
  expect(text("x".repeat(120))).toBe(`${"x".repeat(110)}…`);
  expect(text("see [x](https://e)")).toBe("see \\[x\\](https://e)");
  expect(text("<b>hi</b>")).toBe("\\<b\\>hi\\</b\\>");
  expect(text("a\\b")).toBe("a\\\\b");
});

test("newestFor picks the first release after my commit", () => {
  const rels = [
    { publishedAt: "2024-06-01T00:00:00Z" },
    { publishedAt: "2024-03-01T00:00:00Z" },
    { publishedAt: "2024-01-01T00:00:00Z" },
  ];
  expect(newestFor(rels, "2024-02-01T00:00:00Z")).toBe(rels[1]);
  expect(newestFor(rels, "2024-04-01T00:00:00Z")).toBe(rels[0]);
  expect(newestFor(rels, undefined)).toBeUndefined();
  expect(newestFor([{ publishedAt: null }], "2024-01-01T00:00:00Z")).toBeUndefined();
});
