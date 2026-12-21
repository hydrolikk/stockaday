import { describe, expect, it } from "vitest";
import { amazonAsin, coverUrl } from "@/lib/covers";

describe("book covers", () => {
  it("reads the ASIN from Amazon product links", () => {
    expect(amazonAsin("https://www.amazon.com/Lean-Startup/dp/0307887898/ref=sr_1_1?crid=X")).toBe("0307887898");
    expect(amazonAsin("https://www.amazon.com/dp/B01COR1GM2/?bestFormat=true")).toBe("B01COR1GM2");
    expect(amazonAsin("https://www.amazon.ca/gp/product/b004w2ubyw")).toBe("B004W2UBYW");
    expect(amazonAsin("https://www.amazon.com/dp/0307887898")).toBe("0307887898");
  });

  it("finds none in searches, other shops or bad links", () => {
    expect(amazonAsin("https://www.amazon.com/s?k=patagonia+vest")).toBeNull();
    expect(amazonAsin("https://www.example.com/dp/0307887898")).toBeNull();
    expect(amazonAsin("https://www.amazon.com/dp/123")).toBeNull();
    expect(amazonAsin("not a url")).toBeNull();
    expect(amazonAsin(null)).toBeNull();
  });

  it("prefers the pasted cover", () => {
    expect(coverUrl({ url: "https://www.amazon.com/dp/0307887898", coverUrl: null }))
      .toBe("https://m.media-amazon.com/images/P/0307887898.01._SCLZZZZZZZ_SX500_.jpg");
    expect(coverUrl({ url: "https://www.amazon.com/dp/0307887898", coverUrl: "https://x.example/c.jpg" }))
      .toBe("https://x.example/c.jpg");
    expect(coverUrl({ url: "https://www.amazon.com/s?k=book", coverUrl: null })).toBeNull();
  });
});
