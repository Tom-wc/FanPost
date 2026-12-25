import { useEffect, useRef, useState } from "react";
import { mpStatus, type MpHealthView, type MpStatus } from "../../shared/mp-health";

export interface MpHealthState {
  appId: string;
  health: MpHealthView | null;
  status: MpStatus;
  checking: boolean;
  recheck: () => Promise<void>;
}

export function useMpHealth(): MpHealthState {
  const [appId, setAppId] = useState("");
  const [health, setHealth] = useState<MpHealthView | null>(null);
  const [checking, setChecking] = useState(false);
  const auto = useRef(false);
  const recheck = async () => {
    setChecking(true);
    try {
      setHealth(await window.fanpost.checkMp());
    } catch (e) {
      setHealth({ state: "offline", appId, checkedAt: new Date().toISOString(), message: String(e instanceof Error ? e.message : e) });
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    void window.fanpost.getMp().then((r) => {
      setAppId(r.appId);
      setHealth(r.health);
    }).catch(() => undefined);
    return window.fanpost.onMpHealth(setHealth);
  }, []);
  const status = mpStatus(appId, health, Date.now());
  useEffect(() => {
    if (auto.current || !appId || !status.stale) return;
    auto.current = true;
    void recheck();
  }, [appId, status.stale]);
  return { appId, health, status, checking, recheck };
}
