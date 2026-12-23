import { afterEach, describe, expect, it, vi } from "vitest";
import { PREVIEW, nameInText, previewItems, slugFor } from "@/lib/lifestyleRules";

vi.mock("server-only", () => ({}));
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ categories: [] as Row[] | Error, items: [] as Row[] }));
vi.mock("@/lib/db", () => ({
  sql: Object.assign(async () => {
    if (db.categories instanceof Error) throw db.categories;
    return db.categories;
  }, { unsafe: async () => db.items }),
}));
const { categories, shelves } = await import("@/lib/lifestyle");

const item = (item_id: number, category: string, url: string, more: Row = {}) => ({
  item_id, category, title: `Item ${item_id}`, subtitle: "", note: "", url, cover_url: null, position: item_id, visible: true, ...more,
});
afterEach(() => vi.unstubAllEnvs());

describe("Lifestyle", () => {
  it("previews the first items, those with a picture first", () => {
    const items = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id }));
    const ids = (missing: number[]) => previewItems(items, new Set(missing)).map((i) => i.id);
    expect(ids([])).toEqual([1, 2, 3, 4, 5]);
    expect(ids([2, 3])).toEqual([1, 4, 5, 6, 7]);
    expect(ids([1, 2, 4, 5])).toEqual([3, 6, 7, 1, 2]);
    expect(ids([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 4, 5]);
    expect(previewItems(items.slice(0, 2), new Set([1])).map((i) => i.id)).toEqual([2, 1]);
    expect(previewItems(items, new Set())).toHaveLength(PREVIEW);
  });

  it("makes a category's address from its name", () => {
    expect(slugFor("Books")).toBe("books");
    expect(slugFor("  Desk & office ")).toBe("desk-office");
    expect(slugFor("Café à la maison")).toBe("cafe-a-la-maison");
    expect(slugFor("&!")).toBe("");
    const long = slugFor(`${"a".repeat(39)} bc`);
    expect(long).toBe("a".repeat(39)); // cut at 40 characters, without the hyphen left at the end
  });

  it("writes a category's name inside a sentence", () => {
    expect(nameInText("Books")).toBe("books");
    expect(nameInText("Desk & office")).toBe("desk & office");
    expect(nameInText("NYC guides")).toBe("NYC guides");
    expect(nameInText("3D prints")).toBe("3D prints");
  });

  it("groups the items by category, without those it can't link to nor empty categories", async () => {
    vi.stubEnv("AMAZON_ASSOCIATE_TAG", "test-20");
    const c = { intro: "", button: "Shop", position: 1 };
    db.categories = [{ slug: "desk", name: "Desk", image: "photo", ...c }, { slug: "empty", name: "Empty", image: "photo", ...c },
      { slug: "trips", name: "Trips", image: "none", ...c }];
    db.items = [
      item(1, "desk", "https://www.amazon.com/dp/B00000000V"), item(2, "desk", "http://insecure.example/x"),
      item(3, "trips", "https://www.booking.com/x"), item(4, "desk", "https://shop.example/x"),
      item(5, "desk", "https://shop.example/y", { cover_url: "https://shop.example/y.jpg" }),
    ];
    const list = await shelves();
    expect(list.map((s) => [s.slug, s.items.map((i) => i.id)])).toEqual([["desk", [1, 4, 5]], ["trips", [3]]]);
    expect(list[0].items.map((i) => [i.href, i.shop, i.image])).toEqual([
      ["https://www.amazon.com/dp/B00000000V?tag=test-20", "Amazon", "https://m.media-amazon.com/images/P/B00000000V.01._SCLZZZZZZZ_SX500_.jpg"],
      ["https://shop.example/x", "shop.example", null],
      ["https://shop.example/y", "shop.example", "https://shop.example/y.jpg"],
    ]);
    expect(list[1].items[0].image).toBeNull();
  });

  // The site deploys before the nightly run applies migration 0033.
  it("shows the three groups of before while the categories' table is missing", async () => {
    db.categories = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const { list, editable } = await categories();
    expect(editable).toBe(false);
    expect(list.map((c) => [c.slug, c.name])).toEqual([["books", "Books"], ["vests", "Clothing"], ["flights", "Flights"]]);
    db.categories = Object.assign(new Error("down"), { code: "08006" });
    await expect(categories()).rejects.toThrow("down");
  });
});
