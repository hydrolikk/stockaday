"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { TOO_MANY, hit, watchLimit } from "@/lib/rateLimit";
import { findStock, getStockById } from "@/lib/stocks";
import { getViewer } from "@/lib/viewer";
import { addToWatchlist, removeFromWatchlist, setCompared } from "@/lib/watchlist";

// Watchlist and comparator (SPEC §5.12), for members. Each action is a public endpoint: it reads
// the viewer again, counts against the rate limit, and the library checks the limits again.

export type WatchReply = { ok: boolean; message: string };

async function member(): Promise<{ id: string } | WatchReply> {
  const v = await getViewer();
  if (!v.accounts || !v.user) return { ok: false, message: "Log in first." };
  if (!v.premium) return { ok: false, message: "Watchlists are for members." };
  const verdict = await hit(watchLimit(), await headers());
  if (!verdict.ok) return { ok: false, message: TOO_MANY };
  return { id: v.user.id };
}

function done(message: string, ticker?: string): WatchReply {
  revalidatePath("/watchlist");
  if (ticker) revalidatePath(`/stock/${encodeURIComponent(ticker)}`);
  return { ok: true, message };
}

const validId = (raw: unknown) => {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** Adds a stock by ticker (the watchlist's search). */
export async function addTickerAction(ticker: string): Promise<WatchReply> {
  const m = await member();
  if ("message" in m) return m;
  const found = await findStock(String(ticker).slice(0, 20));
  if (found.kind !== "found") return { ok: false, message: "No such stock." };
  const err = await addToWatchlist(m.id, found.stock.id);
  return err ? { ok: false, message: err } : done(`Added ${found.stock.ticker}.`, found.stock.ticker);
}

/** Adds or removes a stock by id (the button on a stock page, Remove on the watchlist). */
export async function watchAction(securityId: number, on: boolean): Promise<WatchReply> {
  const m = await member();
  if ("message" in m) return m;
  const id = validId(securityId);
  const stock = id ? await getStockById(id) : null;
  if (!stock) return { ok: false, message: "No such stock." };
  if (on) {
    const err = await addToWatchlist(m.id, stock.id);
    return err ? { ok: false, message: err } : done(`Added ${stock.ticker}.`, stock.ticker);
  }
  await removeFromWatchlist(m.id, stock.id);
  return done(`Removed ${stock.ticker}.`, stock.ticker);
}

/** Puts a watched stock in the comparator or takes it out. */
export async function compareAction(securityId: number, on: boolean): Promise<WatchReply> {
  const m = await member();
  if ("message" in m) return m;
  const id = validId(securityId);
  if (!id) return { ok: false, message: "That stock is not on your watchlist." };
  const err = await setCompared(m.id, id, Boolean(on));
  return err ? { ok: false, message: err } : done("");
}
