import "server-only";
import { accountsSql } from "./accountsDb";
import type { ImageInfo, Picture, Side } from "./pictureRules";

// Streamers' pictures (SPEC §5.11), kept in the accounts database. Only their owner's pages load
// them, and the admin's page about that user.

/** The table is missing until the nightly update after the merge has run migration 0035. */
const missing = (err: unknown) => ["42P01", "42703"].includes((err as { code?: string }).code ?? "");
const NOT_YET = "Stream pictures start after the next nightly update.";

/** The user's pictures, without the files themselves; null before migration 0035. */
export async function picturesOf(userId: string): Promise<Picture[] | null> {
  try {
    return await accountsSql()<Picture[]>`
      SELECT side, width, height, (extract(epoch FROM updated_at) * 1000)::bigint::text AS version
      FROM stream_pictures WHERE user_id = ${userId} ORDER BY side`;
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

export async function pictureFile(userId: string, side: Side): Promise<{ mime: string; bytes: Buffer } | null> {
  try {
    const [r] = await accountsSql()<{ mime: string; bytes: Buffer }[]>`
      SELECT mime, bytes FROM stream_pictures WHERE user_id = ${userId} AND side = ${side}`;
    return r ?? null;
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/**
 * Saves or replaces one picture. The plan is checked in the statement itself, except for an admin
 * trying it in a preview. Returns an error, or null.
 */
export async function savePicture(
  userId: string, side: Side, image: ImageInfo, bytes: Buffer, preview = false,
): Promise<string | null> {
  try {
    const rows = await accountsSql()`
      INSERT INTO stream_pictures (user_id, side, mime, width, height, bytes)
      SELECT user_id, ${side}, ${image.mime}, ${image.width}, ${image.height}, ${bytes}
      FROM app_users WHERE user_id = ${userId} AND (streamer OR ${preview})
      ON CONFLICT (user_id, side) DO UPDATE SET mime = excluded.mime, width = excluded.width,
        height = excluded.height, bytes = excluded.bytes, updated_at = now()
      RETURNING 1`;
    return rows.length ? null : "Stream pictures are for streamers.";
  } catch (err) {
    if (missing(err)) return NOT_YET;
    throw err;
  }
}

export async function removePicture(userId: string, side: Side): Promise<void> {
  await accountsSql()`DELETE FROM stream_pictures WHERE user_id = ${userId} AND side = ${side}`;
}

/** The switch: hides the pictures without deleting them, or shows them again. */
export async function showPictures(userId: string, on: boolean): Promise<void> {
  await accountsSql()`UPDATE app_users SET show_pictures = ${on}, updated_at = now() WHERE user_id = ${userId}`;
}

/** Deletes the pictures of someone who is no longer a streamer. */
export async function dropPicturesIfEnded(userId: string): Promise<void> {
  try {
    await accountsSql()`
      DELETE FROM stream_pictures p USING app_users u
      WHERE p.user_id = ${userId} AND u.user_id = p.user_id AND NOT u.streamer`;
  } catch (err) {
    if (!missing(err)) throw err;
  }
}
