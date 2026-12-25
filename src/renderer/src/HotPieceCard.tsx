import { Alert, Button, Checkbox, Input, Popover, Space, Tag, Tooltip } from "antd";
import { PlayCircleOutlined } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import { accountLabel } from "../../shared/accounts";
import { supportsType } from "../../shared/platform-rules";
import type { GenKind } from "../../shared/hot-kind";
import { PlatformLogo } from "./PlatformLogo";
import { ThumbRow } from "./HotPreview";
import { GenStockKeys } from "./GenStockKeys";
import type { HotMedia, HotPiece } from "./useHotMedia";

interface HotPieceCardProps {
  piece: HotPiece;
  index: number;
  account?: Account;
  kind: GenKind;
  kept: boolean;
  showCards: boolean;
  photoKey: boolean;
  media: HotMedia;
  onKeep: (on: boolean) => void;
  onEdit: (patch: Partial<Pick<HotPiece, "title" | "description">>) => void;
  onPhotoKey: (ready: boolean) => void;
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

function CardsRow({ index: i, photoKey, media, onPhotoKey }: Pick<HotPieceCardProps, "index" | "photoKey" | "media" | "onPhotoKey">) {
  const { cards, cardBusy, busyPhotos } = media;
  const nextStyle = cards[i] ? cards[i].style + 1 : i;
  return (
    <div className="hot-cards">
      <div className="hot-cards-head">
        <span className="muted">配图二选一：文字卡片（本地）、照片卡片（Pixabay 免费图库，按内容配图）。点缩略图看大图</span>
        <Space size={4}>
          <Button size="small" loading={cardBusy === i && !busyPhotos} disabled={cardBusy >= 0 && cardBusy !== i} onClick={() => void media.makeCards(i, nextStyle, false)}>{cards[i] && !cards[i].photos ? "换个配色" : "文字卡片"}</Button>
          <Tooltip title={photoKey ? "按每张卡片的内容，从 Pixabay 免费图库搜相关照片做底图，可商用" : "先点右边「填 Key」，填 Pixabay 的免费 Key"}>
            <Button size="small" loading={cardBusy === i && busyPhotos} disabled={!photoKey || (cardBusy >= 0 && cardBusy !== i)} onClick={() => void media.makeCards(i, nextStyle, true)}>{cards[i]?.photos ? "换个配色" : "照片卡片"}</Button>
          </Tooltip>
          <Popover trigger="click" placement="bottomRight" content={<div className="hot-stock-keys"><GenStockKeys onReady={onPhotoKey} /></div>}>
            <Button size="small" type="link">{photoKey ? "改 Key" : "填 Key"}</Button>
          </Popover>
        </Space>
      </div>
      {cards[i] ? <ThumbRow files={cards[i].files} thumbs={cards[i].thumbs} label={cards[i].photos ? "照片卡片" : "文字卡片"} /> : null}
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
