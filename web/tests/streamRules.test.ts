import { describe, expect, it } from "vitest";
import {
  authorizeUrl, channelFrom, channelUrl, linkResult, pkceChallenge, randomToken, readPending, validChannel,
} from "@/lib/streamRules";

describe("stream links", () => {
  it("builds each platform's sign-in address", () => {
    const t = new URL(authorizeUrl("twitch", "cid", "https://stockaday.app/api/stream/twitch/callback", "st", "ch"));
    expect(t.origin + t.pathname).toBe("https://id.twitch.tv/oauth2/authorize");
    expect(Object.fromEntries(t.searchParams)).toMatchObject({
      client_id: "cid", response_type: "code", state: "st", scope: "", force_verify: "true",
      redirect_uri: "https://stockaday.app/api/stream/twitch/callback",
    });
    expect(t.searchParams.has("code_challenge")).toBe(false);
    const k = new URL(authorizeUrl("kick", "kid", "https://x/cb", "st", "ch"));
    expect(k.origin + k.pathname).toBe("https://id.kick.com/oauth/authorize");
    expect(Object.fromEntries(k.searchParams)).toMatchObject({
      client_id: "kid", scope: "user:read channel:read", code_challenge: "ch", code_challenge_method: "S256",
    });
  });

  it("computes the PKCE challenge of RFC 7636's example", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
      .toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });

  it("reads the channel from each platform's reply", () => {
    expect(channelFrom("twitch", { data: [{ id: "141981764", login: "twitchdev", display_name: "TwitchDev" }] }))
      .toEqual({ id: "141981764", channel: "twitchdev" });
    expect(channelFrom("kick", { data: [{ broadcaster_user_id: 123, slug: "some-streamer" }] }))
      .toEqual({ id: "123", channel: "some-streamer" });
    expect(channelFrom("kick", { data: [{ user_id: 9, name: "fallback_name" }] }))
      .toEqual({ id: "9", channel: "fallback_name" });
    expect(channelFrom("twitch", { data: [] })).toBeNull();
    expect(channelFrom("twitch", { data: [{ id: "1", login: "bad name/../" }] })).toBeNull();
    expect(channelFrom("kick", null)).toBeNull();
  });

  it("links to the channel and accepts only plain channel names", () => {
    expect(channelUrl({ platform: "twitch", channel: "TwitchDev" })).toBe("https://www.twitch.tv/twitchdev");
    expect(channelUrl({ platform: "kick", channel: "some-streamer" })).toBe("https://kick.com/some-streamer");
    expect(validChannel("a_b-9")).toBe(true);
    for (const bad of ["", "a b", "x".repeat(41), "<script>", 5]) expect(validChannel(bad)).toBe(false);
  });

  it("keeps a pending sign-in for ten minutes only", () => {
    const p = { platform: "kick", state: "s", verifier: "v", userId: "u", expires: 2000 };
    expect(readPending(JSON.stringify(p), 1000)).toMatchObject({ platform: "kick", userId: "u" });
    expect(readPending(JSON.stringify(p), 3000)).toBeNull();
    expect(readPending(JSON.stringify({ ...p, platform: "youtube" }), 1000)).toBeNull();
    expect(readPending("not json", 1000)).toBeNull();
    expect(readPending(null)).toBeNull();
  });

  it("says how a link went, and nothing for a word that is not ours", () => {
    expect(linkResult("linked-kick")).toEqual({ flash: "Your Kick channel is linked." });
    expect(linkResult("unlinked")).toEqual({ flash: "The channel is unlinked." });
    expect(linkResult("denied")).toEqual({ error: "The link was cancelled." });
    const odd = ["constructor", "toString", "__proto__", "hasOwnProperty", "linked-constructor", "linked-", "x", "",
      undefined, ["denied", "denied"]];
    for (const word of odd) expect(linkResult(word), String(word)).toEqual({});
  });
});
