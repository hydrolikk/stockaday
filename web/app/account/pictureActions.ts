"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { MAX_BYTES, type Side, isSide, readImage } from "@/lib/pictureRules";
import { TOO_MANY, hit, pictureLimit } from "@/lib/rateLimit";
import { removePicture, savePicture, showPictures } from "@/lib/streamPictures";
import { getViewer } from "@/lib/viewer";

// A streamer's changes to their own pictures (SPEC §5.11). Every action checks the plan again: a
// server action is a public endpoint, whatever page showed its button.

export type PictureReply = { ok: boolean; message: string };
const fail = (message: string): PictureReply => ({ ok: false, message });

/** An admin seeing the site as a streamer can try it with pictures of their own. */
async function streamer(): Promise<{ id: string; preview: boolean } | { error: PictureReply }> {
  const v = await getViewer();
  if (!v.account?.streamer) return { error: fail("Stream pictures are for streamers.") };
  if (!(await hit(pictureLimit(), await headers())).ok) return { error: fail(TOO_MANY) };
  return { id: v.account.userId, preview: !!v.preview };
}

export async function uploadPicture(form: FormData): Promise<PictureReply> {
  const who = await streamer();
  if ("error" in who) return who.error;
  const side = form.get("side");
  const file = form.get("picture");
  if (!isSide(side) || !(file instanceof Blob)) return fail("Pick a picture first.");
  if (file.size > MAX_BYTES) return fail("That picture is too large.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const image = readImage(bytes);
  if (!image) return fail("That file can't be read as a picture. Use a JPG, PNG or WebP.");
  const error = await savePicture(who.id, side, image, bytes, who.preview);
  if (error) return fail(error);
  revalidatePath("/account");
  return { ok: true, message: `The ${side} picture is saved.` };
}

export async function deletePicture(side: Side): Promise<PictureReply> {
  const who = await streamer();
  if ("error" in who) return who.error;
  if (!isSide(side)) return fail("No such picture.");
  await removePicture(who.id, side);
  revalidatePath("/account");
  return { ok: true, message: `The ${side} picture is removed.` };
}

export async function switchPictures(on: boolean): Promise<PictureReply> {
  const who = await streamer();
  if ("error" in who) return who.error;
  await showPictures(who.id, on === true);
  revalidatePath("/account");
  return { ok: true, message: on === true ? "Your pictures are showing." : "Your pictures are hidden." };
}
