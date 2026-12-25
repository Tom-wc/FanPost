import { useEffect, useRef, useState } from "react";
import type { MiaobiArticle, MiaobiLength, MiaobiMode } from "../../shared/miaobi";

export interface MiaobiRunInput {
  mode: MiaobiMode;
  topic: string;
  length: MiaobiLength;
  styleId?: string;
  reference?: string;
}

const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "").replace(/^QUOTA:/, "");

export function useMiaobiRun() {
  const [live, setLive] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const idRef = useRef("");

  useEffect(() => window.fanpost.onMiaobiDelta((p) => {
    if (p.requestId === idRef.current) setLive((t) => t + p.delta);
  }), []);

  const run = async (input: MiaobiRunInput): Promise<MiaobiArticle | undefined> => {
    const requestId = "mb-" + Date.now().toString(36);
    idRef.current = requestId;
    setLive("");
    setError("");
    setRunning(true);
    try {
      const r = await window.fanpost.miaobiRun({ ...input, requestId });
      if (idRef.current !== requestId) return undefined;
      if (!r.ok) {
        setError(r.error);
        return undefined;
      }
      return r.article;
    } catch (e) {
      setError(errText(e));
      return undefined;
    } finally {
      if (idRef.current === requestId) setRunning(false);
    }
  };

  const stop = () => {
    const id = idRef.current;
    idRef.current = "";
    setRunning(false);
    if (id) void window.fanpost.miaobiCancel(id);
  };

  return { live, running, error, setError, run, stop };
}

export { errText as miaobiErrText };
