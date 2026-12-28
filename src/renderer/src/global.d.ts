import type { MpDraftInput } from "../../shared/mp-drafts";
import type { MiaobiArticle, MiaobiLength, MiaobiMode, MiaobiStyle } from "../../shared/miaobi";
import type { IpInfo } from "../../main/public-ip";
import type { EnvProgress, EnvState } from "../../main/env-ipc";
import type { ProxyConfig } from "../../shared/account-env";
import type { SafetyRules } from "../../shared/safety";
import type {
  AccountInput,
  AccountPatch,
  AppSettings,
  AppData,
  BrowserBounds,
  ContentType,
  Platform,
  PublishDraft,
} from "../../shared/types";
import type { DraftInput } from "../../shared/drafts";
import type { LicenseView } from "../../shared/license";
import type { AppInfoView, AppLinkKey } from "../../shared/app-info";
import type { BatchState } from "../../main/publish-control";
import type { AiConfigView, AiRunInput } from "../../shared/ai";
import type { LeadsSettings, LeadsView, LeadsScanSummary } from "../../shared/leads";

declare global {
  interface Window {
    fanpost: {
      getData(): Promise<AppData>;
      getRecovery(): Promise<{
        recovered: boolean;
        source: "primary" | "backup" | "temporary" | "empty";
        warning?: string;
      }>;
      addAccount(x: AccountInput): Promise<AppData>;
      removeAccount(id: string): Promise<AppData>;
      updateAccount(id: string, patch: AccountPatch): Promise<AppData>;
      updateSettings(patch: Partial<AppSettings>): Promise<AppData>;
      clearHistory(): Promise<{ removed: number; data: AppData }>;
      cacheSize(): Promise<number>;
      clearCache(): Promise<{ before: number; after: number }>;
      getLicense(): Promise<LicenseView>;
      getSafetyRules(): Promise<{ rules: SafetyRules | null; ok: boolean; version: string; issuedAt: string }>;
      grabUrl(url: string): Promise<{ id: string; data: AppData; skippedImages: number; imageCount: number; notes: string[] }>;
      extractMpTemplate(input: { url?: string; html?: string; site?: string; id?: string }): Promise<{ template: import("../../shared/mp-template").MpTemplate; title: string; url: string }>;
      openMpSite(site: string): Promise<void>;
      importDoc(): Promise<{ id: string; data: AppData; note?: string; notes: string[]; imageCount: number } | undefined>;
      importNotes(kind: "sheet" | "folder"): Promise<{ data: AppData; count: number; problems: string[] } | undefined>;
      scanPack(): Promise<{ folder: string; rows: import("../../shared/content-pack").PackRow[]; problems: string[] } | undefined>;
      openPackMedia(file: string): Promise<void>;
      commitPack(picks: Array<{ id: string; accountIds: string[] }>): Promise<{ data: AppData; ids: string[]; rowIds: string[] }>;
      saveNoteTemplate(): Promise<string | undefined>;
      getMp(): Promise<{ appId: string; health: import("../../shared/mp-health").MpHealthView | null }>;
      checkMp(): Promise<import("../../shared/mp-health").MpHealthView>;
      onMpHealth(callback: (h: import("../../shared/mp-health").MpHealthView) => void): () => void;
      saveMp(appId: string, secret: string): Promise<{ appId: string; health?: import("../../shared/mp-health").MpHealthView }>;
      clearMp(): Promise<void>;
      mpDraft(id: string | undefined, a: MpDraftInput): Promise<{ mediaId: string; id: string; data: AppData }>;
      mpStore(id: string | undefined, a: MpDraftInput): Promise<{ id: string; data: AppData }>;
      miaobiStyles(): Promise<MiaobiStyle[]>;
      miaobiSaveStyles(styles: MiaobiStyle[]): Promise<MiaobiStyle[]>;
      miaobiGrab(url: string): Promise<{ title: string; text: string; url: string }>;
      miaobiRun(input: { requestId: string; mode: MiaobiMode; topic: string; length: MiaobiLength; styleId?: string; reference?: string }): Promise<{ ok: true; article: MiaobiArticle; model: string } | { ok: false; error: string }>;
      miaobiImageSlots(input: { title: string; body: string; topic?: string; aiStyle?: { id: string; custom?: string } }): Promise<ImageSlot[]>;
      miaobiCancel(requestId: string): Promise<boolean>;
      onMiaobiDelta(callback: (p: { requestId: string; delta: string }) => void): () => void;
      mpRemove(id: string): Promise<AppData>;
      mpImport(kind: "url" | "doc", arg?: string): Promise<{ id: string; data: AppData; imageCount: number; bodyImages: number; previewImages: number; skippedImages: number; sourceKind?: string; note?: string } | undefined>;
      mpCopy(a: MpDraftInput): Promise<{ images: number; skipped: number }>;
      getIp(force?: boolean): Promise<IpInfo>;
      getEnvs(): Promise<EnvState>;
      setEnvProxy(id: string, proxy: ProxyConfig | null, keepPassword?: boolean): Promise<EnvState>;
      bulkEnvProxy(ids: string[], text: string): Promise<EnvState>;
      checkEnvExit(id: string): Promise<EnvState>;
      preflightEnv(ids: string[]): Promise<Array<{ accountId: string; text: string }>>;
      extractProxies(url: string): Promise<string[]>;
      checkEnvMany(ids: string[]): Promise<EnvState>;
      clearEnvMany(ids: string[]): Promise<EnvState>;
      regenerateEnvMany(ids: string[]): Promise<EnvState>;
      onEnvProgress(callback: (p: EnvProgress) => void): () => void;
      regenerateEnv(id: string): Promise<EnvState>;
      setRequireProxy(platform: Platform, value: boolean): Promise<EnvState>;
      onEnvChanged(callback: () => void): () => void;
      onMpProgress(callback: (text: string) => void): () => void;
      activateLicense(key: string): Promise<LicenseView>;
      activateAddon(key: string): Promise<LicenseView>;
      onLicenseChanged(callback: (v: LicenseView) => void): () => void;
      refreshLicense(): Promise<LicenseView>;
      unbindLicense(): Promise<LicenseView>;
      getAppInfo(force?: boolean): Promise<AppInfoView>;
      getTutorial(): Promise<string>;
      openAppLink(key: AppLinkKey): Promise<void>;
      openUrl(url: string): Promise<void>;
      copyText(text: string): Promise<boolean>;
      removeHistory(draftIds: string[]): Promise<{ removed: number; data: AppData }>;
      setAccountSelection(
        type: ContentType,
        accountIds: string[],
      ): Promise<AppData>;
      showBrowser(id: string, target?: "home" | "publish" | "reveal"): Promise<void>;
      hideBrowser(): Promise<void>;
      closeBrowser(id: string): Promise<void>;
      setBrowserBounds(b: BrowserBounds): Promise<void>;
      browserNavigate(
        a: "back" | "forward" | "reload" | "home",
        id: string,
      ): Promise<void>;
      pickFiles(k: "video" | "images" | "cover"): Promise<string[]>;
      extractCover(
        videoPath: string,
      ): Promise<{ path: string; dataUrl: string } | undefined>;
      saveDraft(id: string | undefined, d: DraftInput): Promise<{ id: string; data: AppData }>;
      removeDraft(id: string): Promise<AppData>;
      removeDrafts(ids: string[]): Promise<{ removed: number; data: AppData }>;
      publishSaved(ids: string[]): Promise<{ queued: number; skipped: number; failed: string[]; data: AppData }>;
      scheduleSaved(plan: { id: string; at: string }[]): Promise<{ queued: number; skipped: number; failed: string[]; data: AppData }>;
      setDirty(dirty: boolean): Promise<void>;
      confirmClose(): Promise<void>;
      onCloseRequest(callback: () => void): () => void;
      createPublish(
        d: Omit<PublishDraft, "id" | "createdAt">,
      ): Promise<AppData>;
      autoPublish(draftId: string): Promise<AppData>;
      setPublishSchedule(draftId: string, at: string | null): Promise<AppData>;
      getMissedSchedules(): Promise<Array<{ id: string; title: string; type: "video" | "image_text"; scheduledAt: string; pending: number }>>;
      runScheduledNow(draftId: string): Promise<AppData>;
      retryFailedTasks(draftId: string): Promise<{ retried: number }>;
      getPublishState(): Promise<BatchState>;
      pausePublish(): Promise<BatchState>;
      resumePublish(): Promise<BatchState>;
      stopPublish(): Promise<BatchState>;
      onPublishState(callback: (state: BatchState) => void): () => void;
      openTask(id: string): Promise<AppData>;
      completeTask(id: string): Promise<AppData>;
      checkTask(id: string): Promise<{ ok: boolean; reason?: string; data: AppData }>;
      previewTask(id: string): Promise<{ live: string; snapshot: string }>;
      openPublished(id: string): Promise<void>;
      readNotifications(ids: string[] | "all"): Promise<AppData>;
      clearNotifications(): Promise<AppData>;
      patrolAccounts(): Promise<{ checked: number; offline: number; skipped: boolean; data: AppData }>;
      onPatrolProgress(callback: (p: { done: number; total: number; accountId?: string; state?: "checking" | "online" | "offline" | "unknown" }) => void): () => void;
      readThumb(filePath: string): Promise<string>;
      pathForFile(file: File): string;
      onNotificationOpen(callback: () => void): () => void;
      onNotification(
        callback: (n: { level: string; title: string; message: string }) => void,
      ): () => void;
      failTask(id: string, reason: string): Promise<AppData>;
      dismissTasks(ids: string[]): Promise<AppData>;
      dismissAllTasks(): Promise<AppData>;
      onDataChanged(callback: () => void): () => void;
      getAiConfig(): Promise<AiConfigView & { ready: boolean; templates: boolean }>;
      saveAiConfig(config: unknown): Promise<AiConfigView & { ready: boolean }>;
      testAi(id: string): Promise<{ ok: boolean; ms?: number; sample?: string; model?: string; error?: string }>;
      /** 未保存的草稿直接测连通；key 留空则用已保存的 */
      probeAi(draft: { id?: string; name?: string; baseUrl: string; model: string; apiKey?: string }): Promise<{ ok: boolean; ms: number; sample?: string; model?: string; baseUrl?: string; error?: string }>;
      /** 拉服务商的模型列表，省得手抄模型名手抄错 */
      listAiModels(input: { id?: string; baseUrl: string; apiKey?: string }): Promise<{ ok: boolean; models: string[]; baseUrl?: string; error?: string }>;
      runAi(input: AiRunInput): Promise<{ ok: boolean; error?: string; text?: string }>;
      getImageConfig(): Promise<import("../../shared/ai-image").ImageConfigView & { ready: boolean; templates: boolean }>;
      saveImageConfig(config: unknown): Promise<import("../../shared/ai-image").ImageConfigView & { ready: boolean }>;
      testImage(id: string): Promise<{ ok: boolean; ms?: number; sample?: string; model?: string; error?: string }>;
      probeImage(draft: { id?: string; name?: string; baseUrl: string; model: string; apiKey?: string; size?: string }): Promise<{ ok: boolean; ms: number; sample?: string; model?: string; baseUrl?: string; error?: string }>;
      listImageModels(input: { id?: string; baseUrl: string; apiKey?: string; headers?: Record<string, string> }): Promise<{ ok: boolean; models: string[]; baseUrl?: string; error?: string }>;
      generateImageBatch(input: { slots: Array<{ prompt: string; size?: string }> }): Promise<{ ok: boolean; results: Array<{ ok: boolean; images: string[]; prompt: string; size: string; ms: number; error?: string }>; ms: number; model?: string; error?: string }>;
      saveImageFile(input: { data: string }): Promise<{ ok: boolean; path?: string; error?: string }>;
      exportImage(input: { data: string; name?: string }): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
      hotList(input: { sources?: string[]; accountId?: string; force?: boolean }): Promise<{ items: import("../../shared/hot").ScoredTopic[]; errors: string[]; fetchedAt: number }>;
      hotProfiles(): Promise<import("../../shared/hot").AccountProfile[]>;
      hotSaveProfile(profile: unknown): Promise<import("../../shared/hot").AccountProfile>;
      hotLearn(accountId: string): Promise<import("../../shared/hot").AccountProfile>;
      hotGenerate(input: { topic: string; material?: string; accountIds: string[]; angle?: string }): Promise<unknown>;
      hotCommentTopics(accountId: string): Promise<{ comments: number; topics: Array<{ title: string; angle: string; why: string; count: number }> }>;
      hotRecord(list: Array<{ accountId: string; title: string; topic: string }>): Promise<number>;
      hotVideo(input: { accountId: string; title: string; body: string; style?: number; voice?: string; voiceEngine?: "system" | "cloud" }): Promise<{ file: string; cover: string }>;
      hotCards(input: { accountId: string; title: string; body: string; style?: number; photos?: boolean | "auto" | "ai"; fresh?: boolean; aiStyle?: { id: string; custom?: string } }): Promise<string[]>;
      hotSuggest(accountId: string): Promise<Array<{ title: string; source: string; heat: number; angle: string; why: string }>>;
      cancelAi(requestId: string): Promise<boolean>;
      onAiDelta(callback: (p: { requestId: string; delta: string }) => void): () => void;
      onAiDone(callback: (p: { requestId: string; ok: boolean; text: string; error?: string; model?: string }) => void): () => void;
      getLeads(): Promise<LeadsView>;
      genStockKeys(): Promise<{ pexels: boolean; pixabay: boolean }>;
      genStockSave(input: { pexels?: string; pixabay?: string }): Promise<{ pexels: boolean; pixabay: boolean }>;
      genStockTest(): Promise<{ ok: boolean; count: number; error?: string }>;
      genStockSignup(source: "pexels" | "pixabay"): Promise<void>;
      genVoiceConfig(): Promise<import("../../shared/tts").VoiceConfigView & { configured: boolean }>;
      genVoiceSave(input: unknown): Promise<import("../../shared/tts").VoiceConfigView & { configured: boolean }>;
      genVoiceTest(input?: { provider?: unknown; reuseAiKey?: boolean }): Promise<{ ok: boolean; ms?: number; seconds?: number; error?: string }>;
      saveLeadsSettings(settings: LeadsSettings): Promise<{ settings: LeadsSettings }>;
      scanLeads(input?: Platform[] | { platforms?: Platform[]; accountIds?: string[]; kind?: "comment" | "dm" }): Promise<{ ok: boolean; error?: string; summary?: LeadsScanSummary }>;
      probeLeads(input: Platform | { platform: Platform; accountId?: string; url?: string; script?: string; waitMs?: number; visible?: boolean }): Promise<{ ok: boolean; error?: string; account?: string; probe?: unknown }>;
      replyLead(input: { id: string; text?: string; send?: boolean }): Promise<{ ok: boolean; sent?: boolean; hint?: string; error?: string; sendButton?: string }>;
      replyAllLeads(input: { ids?: string[]; platforms?: Platform[]; kind?: "comment" | "dm" }): Promise<{
        ok: boolean;
        error?: string;
        total?: number;
        sent?: number;
        results?: Array<{ platform: Platform; account?: string; author: string; ok: boolean; sent: boolean; error?: string }>;
      }>;
      ignoreLead(id: string): Promise<{ ok: boolean; ignored?: number }>;
      /** 批量忽略（超期评论一次清掉） */
      ignoreLeads(ids: string[]): Promise<{ ok: boolean; ignored: number }>;
      onLeadsChanged(callback: () => void): () => void;
      onLeadsProgress(callback: (p: { done: number; total: number; phase?: "scan" | "reply"; platform?: string; author?: string; finished?: boolean }) => void): () => void;
    };
  }
}
export {};
