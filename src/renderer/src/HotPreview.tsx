import { Image, Modal, Tag } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import { localSrc } from "../../shared/mp-html";

interface ThumbRowProps {
  files: string[];
  thumbs: string[];
  label: string;
}

export function ThumbRow({ files, thumbs, label }: ThumbRowProps) {
  if (!thumbs.some(Boolean)) return null;
  return (
    <div className="hot-thumb-set on">
      <div className="hot-thumb-head">
        <b>{label}</b>
        <Tag color="green" icon={<CheckCircleFilled />}>存草稿 / 分发用这组</Tag>
      </div>
      <Image.PreviewGroup>
        <div className="hot-cards-row">
          {thumbs.map((t, k) =>
            t ? <Image key={k} src={t} height={120} alt={label + " " + (k + 1)} preview={{ src: files[k] ? localSrc(files[k]) : t, mask: "点开看大图" }} /> : null,
          )}
        </div>
      </Image.PreviewGroup>
    </div>
  );
}

export interface HotVideo {
  file: string;
  cover?: string;
  duration?: number;
}

interface VideoModalProps {
  video?: HotVideo;
  title: string;
  onClose: () => void;
}

export function HotVideoModal({ video, title, onClose }: VideoModalProps) {
  return (
    <Modal open={!!video} title={title} footer={null} width={460} onCancel={onClose} destroyOnHidden>
      {video ? <video className="hot-video-preview" src={localSrc(video.file)} controls autoPlay playsInline /> : null}
      <div className="muted">满意就直接存草稿或分发，用的就是这条；改了标题或正文会重新做。</div>
    </Modal>
  );
}
