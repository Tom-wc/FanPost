import { Alert, Button, Checkbox, Input, Space, Tag, Tooltip } from "antd";
import { PlayCircleOutlined } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import { accountLabel } from "../../shared/accounts";
import { supportsType } from "../../shared/platform-rules";
import type { GenKind } from "../../shared/hot-kind";
import { PlatformLogo } from "./PlatformLogo";
import { ThumbRow } from "./HotPreview";
import type { AiStylePref } from "./ai-style";
import type { CardMode, HotMedia, HotPiece } from "./useHotMedia";

const CARD_BTN_STYLE = { width: 112 };

interface HotPieceCardProps {
  piece: HotPiece;
  index: number;
  account?: Account;
  kind: GenKind;
  kept: boolean;
  showCards: boolean;
  photoKey: boolean;
  imageReady: boolean;
  aiStyle: AiStylePref;
  media: HotMedia;
  onKeep: (on: boolean) => void;
  onEdit: (patch: Partial<Pick<HotPiece, "title" | "description">>) => void;
}

function FilmRow({ piece: p, index: i, media }: Pick<HotPieceCardProps, "piece" | "index" | "media">) {
  const empty = !p.title.trim() || !p.description.trim();
  const busy = media.videoBusy;
  return (
    <div className="hot-film">
      <span className="muted">视频用这几张卡片做画面，开了配音会按卡片逐段念；先预览满意再存</span>
      <Space size={4}>
        <Button size="small" icon={<PlayCircleOutlined />} loading={busy === i} disabled={(busy >= 0 && busy !== i) || empty} onClick={() => void media.previewVideo(i)}>
          {busy === i ? "正在做视频…" : media.videos[i] ? "看视频" : "预览视频"}
        </Button>
      </Space>
    </div>
  );
}

function CardsRow({ index: i, photoKey, imageReady, aiStyle, media }: Pick<HotPieceCardProps, "index" | "photoKey" | "imageReady" | "aiStyle" | "media">) {
  const { cards, cardBusy, busyMode, busyFresh } = media;
  const nextStyle = cards[i] ? cards[i].style + 1 : i;
  const mode = cards[i]?.mode;
  const blocked = cardBusy >= 0;
  const busyHere = cardBusy === i;
  const switching = (m: CardMode) => busyHere && busyMode === m && mode !== m && !busyFresh;
  const regenerating = busyHere && (mode === "ai" ? busyFresh : busyMode === mode);
  const label = mode === "ai" ? "AI 生图卡片" : mode === "photo" ? "照片卡片" : "文字卡片";
  const regen = () => {
    if (!cards[i]) return;
    if (mode === "ai") void media.makeCards(i, cards[i].style, "ai", aiStyle, true);
    else void media.makeCards(i, nextStyle, mode === "photo" ? "photo" : "text", aiStyle);
  };
  return (
    <div className="hot-cards">
      <div className="hot-cards-head">
        <span className="muted">配图三选一：文字卡片（本地）、照片卡片（Pixabay 免费图库）、AI 生图（用「设置 → 功能设置 → 生图模型」里绑定的模型按内容画）。「重新生成」按当前的配图方式再来一组。点缩略图看大图</span>
        <Space size={4}>
          <Tooltip title={mode === "text" ? "当前就是文字卡片" : "本地把标题和要点排成文字卡片，不用联网"}>
            <Button size="small" type={mode === "text" ? "primary" : "default"} style={CARD_BTN_STYLE} loading={switching("text")} disabled={blocked || mode === "text"} onClick={() => void media.makeCards(i, nextStyle, "text", aiStyle)}>文字卡片</Button>
          </Tooltip>
          <Tooltip title={photoKey ? (mode === "photo" ? "当前就是照片卡片" : "按每张卡片的内容，从 Pixabay 免费图库搜相关照片做底图，可商用") : "先到「设置 → 功能设置 → 图库」填 Pixabay 的免费 Key"}>
            <Button size="small" type={mode === "photo" ? "primary" : "default"} style={CARD_BTN_STYLE} loading={switching("photo")} disabled={!photoKey || blocked || mode === "photo"} onClick={() => void media.makeCards(i, nextStyle, "photo", aiStyle)}>照片卡片</Button>
          </Tooltip>
          <Tooltip title={imageReady ? (mode === "ai" ? "当前就是 AI 生图" : "用「设置 → 功能设置 → 生图模型」里绑定的模型，按每张卡片的内容和上面的 AI 生图风格生成底图；本地模型较慢，每张要等 1–3 分钟") : "先到「设置 → 功能设置 → 生图模型」绑定生图模型"}>
            <Button size="small" type={mode === "ai" ? "primary" : "default"} style={CARD_BTN_STYLE} loading={switching("ai")} disabled={!imageReady || blocked || mode === "ai"} onClick={() => void media.makeCards(i, nextStyle, "ai", aiStyle)}>AI 生图</Button>
          </Tooltip>
          {cards[i] && (
            <Tooltip title={mode === "ai" ? "按当前 AI 生图风格和内容重新画一组图" : mode === "photo" ? "按每张卡片的内容重新搜一组照片，换个卡片配色" : "换一套卡片配色重新排"}>
              <Button size="small" type="link" style={CARD_BTN_STYLE} loading={regenerating} disabled={blocked} onClick={regen}>重新生成</Button>
            </Tooltip>
          )}
        </Space>
      </div>
      {cards[i] ? <ThumbRow files={cards[i].files} thumbs={cards[i].thumbs} label={label} /> : null}
    </div>
  );
}

export function HotPieceCard(props: HotPieceCardProps) {
  const { piece: p, account, kind, kept, showCards, onKeep, onEdit } = props;
  return (
    <div className={"hot-piece" + (p.error ? " failed" : "") + (kept ? "" : " off")}>
      <div className="hot-piece-head">
        <Checkbox checked={kept} disabled={Boolean(p.error)} onChange={(e) => onKeep(e.target.checked)} />
        {account && <PlatformLogo platform={account.platform} />}
        <b>{account ? accountLabel(account) : p.accountId}</b>
        <span className="grow" />
        <Tag color="purple">含AI生成内容</Tag>
      </div>
      {p.error ? (
        <Alert type="warning" showIcon message={p.error} />
      ) : (
        <>
          <Input value={p.title} onChange={(e) => onEdit({ title: e.target.value })} />
          <Input.TextArea autoSize={{ minRows: 4, maxRows: 12 }} value={p.description} onChange={(e) => onEdit({ description: e.target.value })} />
          <div className="hot-topics">{p.topics.map((t) => <Tag key={t}>#{t}</Tag>)}</div>
          {kind !== "image_text" && account && supportsType(account.platform, "video") && <FilmRow {...props} />}
          {showCards && kind !== "video" && account && supportsType(account.platform, "image_text") && <CardsRow {...props} />}
        </>
      )}
    </div>
  );
}
