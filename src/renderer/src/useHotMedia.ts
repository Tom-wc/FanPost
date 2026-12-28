import { useState } from "react";
import type { Account } from "../../shared/types";
import type { HotVideo } from "./HotPreview";
import { showError } from "./hot-error";
import type { AiStylePref } from "./ai-style";

export interface HotPiece {
  accountId: string;
  platform: Account["platform"];
  title: string;
  description: string;
  topics: string[];
  error?: string;
}

export type CardMode = "text" | "photo" | "ai";

export interface CardSet {
  style: number;
  mode: CardMode;
  files: string[];
  thumbs: string[];
}

function without<T>(map: Record<number, T>, i: number): Record<number, T> {
  if (!map[i]) return map;
  const next = { ...map };
  delete next[i];
  return next;
}

export function useHotMedia(edits: HotPiece[], accounts: Account[], voiceOn: boolean, voiceCloud: boolean) {
  const [cards, setCards] = useState<Record<number, CardSet>>({});
  const [videos, setVideos] = useState<Record<number, HotVideo & { voice: string }>>({});
  const [videoBusy, setVideoBusy] = useState(-1);
  const [watching, setWatching] = useState(-1);
  const [cardBusy, setCardBusy] = useState(-1);
  const [busyMode, setBusyMode] = useState<CardMode | "">("");
  const [busyFresh, setBusyFresh] = useState(false);
  const dropMedia = (i: number) => {
    setCards((c) => without(c, i));
    setVideos((c) => without(c, i));
  };
  const resetMedia = () => {
    setCards({});
    setVideos({});
  };
  const voiceKey = voiceOn ? (voiceCloud ? "cloud" : "system") : "none";
  const voiceOpts = () => (voiceOn ? (voiceCloud ? { voiceEngine: "cloud" as const } : { voice: "Microsoft Huihui Desktop" }) : {});

  const videoFor = async (i: number) => {
    const p = edits[i];
    const ready = videos[i];
    if (ready && ready.voice === voiceKey) return ready;
    const v = await window.fanpost.hotVideo({ accountId: p.accountId, title: p.title, body: p.description, style: cards[i]?.style ?? i, ...voiceOpts() });
    const made = { ...v, voice: voiceKey };
    setVideos((c) => ({ ...c, [i]: made }));
    return made;
  };

  const previewVideo = async (i: number) => {
    const p = edits[i];
    if (!p || p.error) return;
    setVideoBusy(i);
    try {
      await videoFor(i);
      setWatching(i);
    } catch (e) {
      showError(e);
    } finally {
      setVideoBusy(-1);
    }
  };

  const makeCards = async (i: number, style: number, mode: CardMode, aiStyle: AiStylePref, fresh = false) => {
    const p = edits[i];
    if (!p || p.error) return;
    setCardBusy(i);
    setBusyMode(mode);
    setBusyFresh(fresh);
    try {
      const photos = mode === "text" ? false : mode === "photo" ? true : "ai";
      const files = await window.fanpost.hotCards({ accountId: p.accountId, title: p.title, body: p.description, style, photos, aiStyle, ...(mode === "ai" && fresh ? { fresh: true } : {}) });
      const thumbs = await Promise.all(files.map((f) => window.fanpost.readThumb(f).catch(() => "")));
      setCards((c) => ({ ...c, [i]: { style, mode, files, thumbs } }));
    } catch (e) {
      showError(e);
    } finally {
      setCardBusy(-1);
      setBusyMode("");
      setBusyFresh(false);
    }
  };

  return { cards, videos, videoBusy, watching, setWatching, cardBusy, busyMode, busyFresh, dropMedia, resetMedia, videoFor, previewVideo, makeCards };
}

export type HotMedia = ReturnType<typeof useHotMedia>;
