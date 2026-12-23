import { describe, expect, it } from "vitest";
import { affiliateIds, affiliateUrl, shopName } from "@/lib/affiliate";

const ids = { amazonTag: "test-20", bookingAid: "123" };

describe("affiliate links (SPEC §5.10)", () => {
  it("reads the IDs from env, trimmed, empty = none", () => {
    expect(affiliateIds({ AMAZON_ASSOCIATE_TAG: " t-20 ", BOOKING_AFFILIATE_ID: "" })).toEqual({ amazonTag: "t-20", bookingAid: undefined });
    expect(affiliateIds({})).toEqual({ amazonTag: undefined, bookingAid: undefined });
  });

  it("adds the Amazon tag on Amazon stores and keeps the rest of the link", () => {
    expect(affiliateUrl("https://www.amazon.com/s?k=patagonia+vest", ids)).toBe("https://www.amazon.com/s?k=patagonia+vest&tag=test-20");
    expect(affiliateUrl("https://www.amazon.ca/dp/B000123", ids)).toBe("https://www.amazon.ca/dp/B000123?tag=test-20");
    expect(affiliateUrl("https://amazon.co.uk/dp/X", ids)).toBe("https://amazon.co.uk/dp/X?tag=test-20");
  });

  it("leaves a link that already has a tag, and plain links without IDs", () => {
    expect(affiliateUrl("https://www.amazon.com/dp/X?tag=other-20", ids)).toBe("https://www.amazon.com/dp/X?tag=other-20");
    expect(affiliateUrl("https://www.amazon.com/dp/X", {})).toBe("https://www.amazon.com/dp/X");
  });

  it("adds the Booking.com aid, not on look-alike hosts", () => {
    expect(affiliateUrl("https://flights.booking.com/flights/", ids)).toBe("https://flights.booking.com/flights/?aid=123");
    expect(affiliateUrl("https://www.booking.com/x?aid=9", ids)).toBe("https://www.booking.com/x?aid=9");
    expect(affiliateUrl("https://notbooking.com/x", ids)).toBe("https://notbooking.com/x");
    expect(affiliateUrl("https://amazon.com.evil.io/x", ids)).toBe("https://amazon.com.evil.io/x");
  });

  it("other shops pass through; bad or non-https links are refused", () => {
    expect(affiliateUrl("https://www.patagonia.com/shop/vests", ids)).toBe("https://www.patagonia.com/shop/vests");
    expect(affiliateUrl("http://www.amazon.com/dp/X", ids)).toBeNull();
    expect(affiliateUrl("javascript:alert(1)", ids)).toBeNull();
    expect(affiliateUrl("not a url", ids)).toBeNull();
    expect(affiliateUrl(null, ids)).toBeNull();
  });

  it("names the shop", () => {
    expect(shopName("https://www.amazon.com/s?k=x")).toBe("Amazon");
    expect(shopName("https://amazon.co.uk/dp/X")).toBe("Amazon");
    expect(shopName("https://flights.booking.com/x")).toBe("Booking.com");
    expect(shopName("https://amazon.com.evil.io/x")).toBe("amazon.com.evil.io");
    expect(shopName("https://www.patagonia.com/x")).toBe("patagonia.com");
  });
});
