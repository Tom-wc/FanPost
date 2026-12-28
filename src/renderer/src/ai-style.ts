import { useState } from "react";
import { HOT_AI_STYLES, HOT_AI_STYLE_DEFAULT } from "../../shared/hot-ai-image";

export interface AiStylePref {
  id: string;
  custom: string;
}

const AI_STYLE_KEY = "fanpost.hotAiStyle";
const CUSTOM_MAX = 60;

export function readAiStyle(): AiStylePref {
  try {
    const raw = JSON.parse(localStorage.getItem(AI_STYLE_KEY) || "{}") as { id?: unknown; custom?: unknown };
    const id = typeof raw.id === "string" && HOT_AI_STYLES.some((s) => s.id === raw.id) ? raw.id : HOT_AI_STYLE_DEFAULT;
    return { id, custom: typeof raw.custom === "string" ? raw.custom.slice(0, CUSTOM_MAX) : "" };
  } catch {
    return { id: HOT_AI_STYLE_DEFAULT, custom: "" };
  }
}

export function useAiStyle(): [AiStylePref, (patch: Partial<AiStylePref>) => void] {
  const [aiStyle, setAiStyle] = useState<AiStylePref>(readAiStyle);
  const change = (patch: Partial<AiStylePref>) => {
    setAiStyle((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(AI_STYLE_KEY, JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  };
  return [aiStyle, change];
}
