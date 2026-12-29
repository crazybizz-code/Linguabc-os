"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";
import { bucketOf, SIGNED_FOR, type HomeworkFile, type Picture } from "@/lib/homework/files";

/**
 * A link signed for this person by the storage rules. It runs out, and a phone
 * may lose its connection: `again` asks for a new one, `failed` says it gave up.
 */
function useSigned(bucket: string, path: string, name?: string) {
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  const tries = useRef(0), alive = useRef(true);
  const again = useCallback(async (fresh = false) => {
    if (fresh) tries.current = 0;
    for (; tries.current < 4 && alive.current;) {
      const n = tries.current++;
      if (n) await new Promise((r) => setTimeout(r, 700 * n));
      const { data } = await createClient().storage.from(bucket).createSignedUrl(path, SIGNED_FOR, name ? { download: name } : undefined).catch(() => ({ data: null }));
      if (!alive.current) return;
      if (data) { setState({ url: data.signedUrl }); return; }
    }
    if (alive.current) setState((s) => ({ ...s, failed: true }));
  }, [bucket, path, name]);
  useEffect(() => { alive.current = true; tries.current = 0; void Promise.resolve().then(() => again()); return () => { alive.current = false; }; }, [again]);
  const worked = useCallback(() => { tries.current = 0; }, []);
  return { ...state, again, worked };
}

function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  const t = useT();
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-[#B4483D]">
      {t(what)} <button type="button" onClick={onRetry} className="h-9 rounded-[9px] border border-current px-3 font-medium">{t("Try again")}</button>
    </p>
  );
}

/** Plays a private recording. A lost connection or an old link is picked up again at the same second. */
export function SignedAudio({ bucket, path, className }: { bucket: string; path: string; className?: string }) {
  const { url, failed, again, worked } = useSigned(bucket, path);
  const at = useRef({ time: 0, playing: false });
  if (failed) return <Failed what="The recording could not be loaded. Check your connection." onRetry={() => void again(true)} />;
  return (
    <audio controls preload="metadata" src={url} className={className ?? "w-full"}
      onTimeUpdate={(e) => { const el = e.currentTarget; if (!el.error) at.current.time = el.currentTime; if (el.currentTime > 0) worked(); }}
      onPlay={() => { at.current.playing = true; }}
      onPause={(e) => { if (!e.currentTarget.error) at.current.playing = false; }}
      onLoadedMetadata={(e) => { const el = e.currentTarget; if (at.current.time > 0 && el.currentTime === 0) { el.currentTime = at.current.time; if (at.current.playing) void el.play().catch(() => undefined); } }}
      onError={() => { if (url) void again(); }} />
  );
}

/** Opens larger in its own tab, where two fingers zoom. */
export function SignedImage({ picture: p }: { picture: Picture }) {
  const t = useT();
  const { url, failed, again, worked } = useSigned(bucketOf(p.path), p.path);
  if (failed) return <Failed what="The picture could not be loaded. Check your connection." onRetry={() => void again(true)} />;
  return (
    <figure className="my-3">
      <a href={url} target="_blank" rel="noopener noreferrer" title={t("Open the picture larger")} className="block overflow-hidden rounded-[10px] border border-[#E5E1DA] bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private, signed picture: the image optimiser may not see it */}
        <img src={url} alt={p.alt || t("Picture")} width={p.w} height={p.h} onError={() => { if (url) void again(); }} onLoad={worked}
          className="mx-auto h-auto max-h-[70vh] w-auto max-w-full" style={p.w && p.h ? { aspectRatio: `${p.w} / ${p.h}` } : undefined} />
      </a>
    </figure>
  );
}

function FileLink({ file: f }: { file: HomeworkFile }) {
  const t = useT();
  const pdf = f.path.endsWith(".pdf");   // phones show a PDF; a Word file is saved under its name
  const { url, failed, again } = useSigned(bucketOf(f.path), f.path, pdf ? undefined : f.name);
  // the page may stay open longer than the link lives
  useEffect(() => { const id = setInterval(() => void again(true), (SIGNED_FOR - 600) * 1000); return () => clearInterval(id); }, [again]);
  if (failed) return <Failed what="The file could not be loaded. Check your connection." onRetry={() => void again(true)} />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2.5 rounded-[11px] border border-border/70 bg-white/60 px-3 py-2 text-[13px] font-medium hover:bg-white">
      <FileText className="h-4 w-4 shrink-0 text-[#3B4A42]" aria-hidden /> <span className="min-w-0 flex-1 break-words">{f.name}</span>
      <span className="shrink-0 text-[12px] font-normal text-muted-foreground">{t(pdf ? "Open" : "Download")}</span>
    </a>
  );
}

/** The pictures of an assignment, then its documents. */
export function HomeworkFiles({ files }: { files: HomeworkFile[] }) {
  const docs = files.filter((f) => /\.(pdf|docx)$/.test(f.path));
  return (
    <>
      {files.filter((f) => !docs.includes(f)).map((f) => <SignedImage key={f.path} picture={f} />)}
      {docs.length > 0 && <ul className="space-y-2">{docs.map((f) => <li key={f.path}><FileLink file={f} /></li>)}</ul>}
    </>
  );
}
