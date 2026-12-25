import { useEffect, useRef, type RefObject } from "react";
import type { LeaveGuard } from "./PublishComposer";

const HOT_LEAVE_TEXT = {
  title: "热点创作的稿子还没存",
  body: "生成的稿子和配图还没存进草稿箱。先离开的话，回到「增长 → 热点创作」还能接着改；关掉软件就没了。",
  save: "存入草稿箱",
  leave: "先离开，稿子保留",
};

export function useHotLeaveGuard(guard: RefObject<LeaveGuard | undefined>, active: boolean, dirty: boolean, save: () => Promise<boolean>): void {
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!active || !dirty) return;
    const mine: LeaveGuard = { isDirty: () => true, save: () => saveRef.current(), text: HOT_LEAVE_TEXT };
    guard.current = mine;
    return () => {
      if (guard.current === mine) guard.current = undefined;
    };
  }, [guard, active, dirty]);
}
