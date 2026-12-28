import { useEffect, useState } from "react";
import { Button, Input, Tag, message } from "antd";

interface GenStockKeysProps {
  onReady?: (ready: boolean) => void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));

export function GenStockKeys({ onReady }: GenStockKeysProps) {
  const [ready, setReady] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.fanpost
      .genStockKeys()
      .then((s) => setReady(s.pixabay))
      .catch((e) => message.error(errText(e)));
  }, []);

  useEffect(() => onReady?.(ready), [ready, onReady]);

  const save = async () => {
    setBusy(true);
    try {
      const next = await window.fanpost.genStockSave({ pixabay: key });
      setReady(next.pixabay);
      setKey("");
      const r = await window.fanpost.genStockTest();
      if (r.ok) message.success("Pixabay 连上了，试搜到 " + r.count + " 张图");
      else message.error(r.error ?? "Pixabay 没连上");
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gen-stock">
      <div className="gen-inline">
        <Tag color={ready ? "success" : "default"}>Pixabay {ready ? "已填" : "未填"}</Tag>
        <Button size="small" type="link" onClick={() => void window.fanpost.genStockSignup("pixabay").catch((e) => message.error(errText(e)))}>去免费申请</Button>
      </div>
      <div className="gen-note">热点创作的「照片卡片」用 Pixabay 免费图库，图片可商用不用署名；填了 Key，保存草稿或一键分发时默认也会用照片卡片。登录后点「去免费申请」，在打开的页面往下翻到 Parameters 表，key (required) 那一行就是你的 Key。</div>
      <Input.Password value={key} onChange={(e) => setKey(e.target.value)} placeholder={ready ? "已保存，留空不改" : "粘贴 Pixabay API Key"} />
      <div className="gen-inline">
        <Button type="primary" size="small" loading={busy} disabled={!key.trim()} onClick={() => void save()}>保存并试连</Button>
      </div>
    </div>
  );
}
