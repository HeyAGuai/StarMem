import { expect, test } from "bun:test";
import { buildBrief, rankReferences, type Reference } from "../src/shared/recall.ts";
import { defaultReview } from "../src/shared/types.ts";

const memory = (overrides: Partial<Reference>): Reference => ({
  id: crypto.randomUUID(), title: "Authorization decision", type: "decision",
  summary: "Repository membership controls access.", facts: [], decisions: [], fixes: [], constraints: [],
  files: ["src/auth.ts"], repo: "github.com/team/app", branch: "main", created_at: Date.now(),
  review: { ...defaultReview }, ...overrides,
});

test("recall ranks title, file, branch and verified matches", () => {
  const result = rankReferences([
    memory({ title: "Unrelated note", summary: "No matching content.", files: [], created_at: 10 }),
    memory({ title: "Repository authorization", review: { ...defaultReview, evidence: "verified" }, created_at: 20 }),
  ], { q: "authorization", files: ["src/auth.ts"], branch: "main" });
  expect(result).toHaveLength(1);
  expect(result[0].match_reasons).toContain("title_match");
  expect(result[0].match_reasons).toContain("verified_reference");
  expect(result[0].match_reasons).toContain("current_file");
  const fileMismatch = rankReferences([memory({ files: ["src/other.ts"] })], { q: "", files: ["src/auth.ts"], branch: "" });
  expect(fileMismatch[0].match_reasons).not.toContain("current_file");
});

test("recall removes retracted and superseded records and deduplicates sources", () => {
  const shared = memory({ id: "remote", source: "team" });
  const result = rankReferences([
    memory({ id: "local", source: "local" }),
    memory({ ...shared, review: { ...defaultReview, validity: "superseded", superseded_by: crypto.randomUUID() } }),
    shared,
  ], { q: "", files: [], branch: "" });
  expect(result.map(item => item.id)).toEqual(["remote"]);
});

test("brief alternates local and team references without cutting a record in half", () => {
  const text = buildBrief([
    memory({ id: "local", source: "local" }),
    memory({ id: "team", source: "team" }),
  ]);
  expect(text.indexOf("[team]")).toBeGreaterThan(-1);
  expect(text.indexOf("[local]")).toBeGreaterThan(-1);
  expect(Array.from(text).length).toBeLessThanOrEqual(2500);
  expect(text).toContain("Evidence:");
});
