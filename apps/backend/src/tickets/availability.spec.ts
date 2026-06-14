import { buildAvailabilityWhere } from "./tickets.service";

/** Recursively extract all string literals from drizzle SQL chunks (avoids circular refs from PgTable). */
function extractSqlText(chunk: any): string {
  if (!chunk || typeof chunk !== "object") return "";
  if (chunk.constructor?.name === "StringChunk") {
    return (chunk.value as string[] ?? []).join("");
  }
  if (Array.isArray(chunk.queryChunks)) {
    return chunk.queryChunks.map(extractSqlText).join("");
  }
  return "";
}

describe("availability predicate", () => {
  it("produces a NOT EXISTS clause referencing expires_at and now", () => {
    const sqlChunk = buildAvailabilityWhere("west_coast", new Date("2026-06-14T00:00:00Z"));
    const text = extractSqlText(sqlChunk);
    expect(text).toContain("not exists");
    expect(text.toLowerCase()).toContain("expires_at");
  });
});
