"use client";

import { useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  BEST, MAX_BYTES, MAX_PIXELS, MIN_WINDOW, type Picture, SIDES, type Side, fitInside, looksBlurry, pictureSpace,
} from "@/lib/pictureRules";
import styles from "./account.module.css";
import { type PictureReply, deletePicture, switchPictures, uploadPicture } from "./pictureActions";

const LABEL: Record<Side, string> = { left: "Left picture", right: "Right picture" };
const UNREADABLE = "That file can't be read as a picture. Use a JPG, PNG or WebP.";

/**
 * A streamer's pictures (SPEC §5.11): one for each side of the page. The browser shrinks a picture
 * before sending it, which also drops what a photo says about where and when it was taken.
 */
export function StreamPictures({ pictures, shown }: { pictures: Picture[]; shown: boolean }) {
  const [reply, setReply] = useState<PictureReply | null>(null);
  const [busy, setBusy] = useState<Side | null>(null);
  const [pending, start] = useTransition();
  const [on, setOn] = useOptimistic(shown);
  const space = useSpace();

  const run = (side: Side | null, work: () => Promise<PictureReply>) => {
    setBusy(side);
    setReply(null);
    start(async () => {
      const answer = await work().catch((): PictureReply => ({ ok: false, message: "That didn't work. Try again." }));
      setReply(answer);
      setBusy(null);
    });
  };
  const add = (side: Side, file: File) => run(side, async () => {
    const small = await shrink(file);
    if (!small) return { ok: false, message: UNREADABLE };
    const form = new FormData();
    form.set("side", side);
    form.set("picture", small);
    return uploadPicture(form);
  });

  return (
    <section className="open-section" id="stream-pictures" aria-labelledby="stream-pictures-heading" data-testid="picture-panel">
      <h2 id="stream-pictures-heading" className="section-title">Stream pictures</h2>
      <p className={styles.hint}>
        Your schedule, a sponsor, a joke: a picture on each side of the page, for the people watching
        your stream. They show only on your own screen, while you are signed in, with your channel&rsquo;s
        name under them.
      </p>
      <p className={styles.space} data-testid="picture-space">
        {space === undefined ? null : space ? (
          <strong>Space in this window: {space.width} × {space.height} px on each side.</strong>
        ) : (
          <strong>This window is too narrow: the pictures show from {MIN_WINDOW.toLocaleString("en-US")} px wide.</strong>
        )}{" "}
        <span>
          Best size: {BEST.width} × {BEST.height} px, twice as tall as wide. Any other shape is shown
          whole, never cropped.
        </span>
      </p>
      <div className={styles.pictures}>
        {SIDES.map((side) => {
          const p = pictures.find((x) => x.side === side);
          return (
            <PictureCard
              key={side} side={side} picture={p} busy={busy === side && pending} disabled={pending}
              blurry={!!p && looksBlurry(p, space ?? { width: 388, height: 783 })}
              onAdd={(file) => add(side, file)} onRemove={() => run(side, () => deletePicture(side))}
            />
          );
        })}
      </div>
      {pictures.length > 0 && (
        <label className={styles.switch}>
          <input
            type="checkbox" checked={on} disabled={pending}
            onChange={(e) => {
              const next = e.target.checked;
              run(null, () => { setOn(next); return switchPictures(next); });
            }}
          />
          Show my pictures
        </label>
      )}
      {reply?.message && (
        <p className={reply.ok ? styles.saved : styles.formError} role={reply.ok ? "status" : "alert"} data-testid="picture-reply">
          {reply.message}
        </p>
      )}
    </section>
  );
}

function PictureCard({ side, picture, busy, disabled, blurry, onAdd, onRemove }: {
  side: Side; picture: Picture | undefined; busy: boolean; disabled: boolean; blurry: boolean;
  onAdd: (file: File) => void; onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.pictureCard} data-testid={`picture-card-${side}`}>
      <div className={styles.thumb}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
        {picture ? <img src={`/api/stream-picture/${side}?v=${picture.version}`} alt={`Your ${side} picture`} /> : <span>Empty</span>}
      </div>
      <div>
        <h3 className={styles.label}>{LABEL[side]}</h3>
        <div className={styles.pictureButtons}>
          <button type="button" className={styles.secondary} disabled={disabled} onClick={() => input.current?.click()}
            aria-label={`${picture ? "Replace" : "Add"} the ${side} picture`}>
            {busy ? "Saving…" : picture ? "Replace" : "Add a picture"}
          </button>
          {picture && (
            <button type="button" className={styles.secondary} disabled={disabled} onClick={onRemove} aria-label={`Remove the ${side} picture`}>
              Remove
            </button>
          )}
        </div>
        {blurry && picture && (
          <p className={styles.hint}>It is only {picture.width} × {picture.height} px, so it may look blurry.</p>
        )}
        <input
          ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid={`picture-file-${side}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so picking the same file again counts
            if (file) onAdd(file);
          }}
        />
      </div>
    </div>
  );
}

/** The space beside the page in this window, kept up to date as it is resized; undefined on the server. */
function useSpace() {
  const key = useSyncExternalStore(
    (changed) => { window.addEventListener("resize", changed); return () => window.removeEventListener("resize", changed); },
    () => `${window.innerWidth} ${document.documentElement.clientWidth} ${window.innerHeight}`,
    () => "",
  );
  if (!key) return undefined;
  const [windowWidth, pageWidth, height] = key.split(" ").map(Number);
  return pictureSpace(windowWidth, pageWidth, height);
}

/** Redraws a picture at most as large as a sharp screen needs and small enough to send; null if it can't be read. */
async function shrink(file: File): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const size = fitInside(image, MAX_PIXELS);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, size.width, size.height);
  image.close();
  const save = (type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  for (const quality of [0.92, 0.84, 0.74, 0.6]) {
    const blob = await save("image/webp", quality);
    if (blob?.type !== "image/webp") break; // Safari can't write WebP and answers with a PNG
    if (blob.size <= MAX_BYTES) return blob;
  }
  const png = await save("image/png");
  if (png && png.size <= MAX_BYTES) return png;
  // JPEG has no transparency: put the page's colour behind the picture.
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, size.width, size.height);
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await save("image/jpeg", quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  return null;
}
