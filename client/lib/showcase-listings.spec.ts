import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadShowcaseListings } from "./showcase-listings";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./supabase", () => ({
  supabase: { from: () => ({ select: () => {
    const chain = { order: () => chain, then: (resolve: Function) => resolve(query()) };
    return chain;
  } }) },
}));

describe("showcase schema compatibility", () => {
  beforeEach(() => query.mockReset());

  it("shows the bundled cards when the public table is missing", async () => {
    query.mockReturnValue({ error: { code: "PGRST205" } });
    const cards = await loadShowcaseListings();
    expect(cards).toHaveLength(5);
    expect(cards[0].image_url).toBe("/assets/vehicle-listings/1339223539.jpg");
  });

  it("keeps edits and additional listings from the original schema", async () => {
    const saved = { key: "00000000-0000-4000-8000-001339223539", vehicle: "Edited" };
    const added = { key: "another-key", vehicle: "Additional" };
    query.mockReturnValueOnce({ error: { code: "42703", message: "column original_position does not exist" } })
      .mockReturnValueOnce({ data: [saved, added] });
    const cards = await loadShowcaseListings();
    expect(cards).toHaveLength(6);
    expect(cards[0]).toEqual(saved);
    expect(cards[cards.length - 1]).toEqual(added);
  });

  it("keeps a deliberately empty migrated showcase empty", async () => {
    query.mockReturnValue({ data: [] });
    expect(await loadShowcaseListings()).toEqual([]);
  });

  it("surfaces read failures for retry", async () => {
    const error = { code: "42501", message: "Permission denied" };
    query.mockReturnValue({ error });
    await expect(loadShowcaseListings()).rejects.toEqual(error);
  });
});
