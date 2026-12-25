import { useEffect, useState } from "react";
import { Button, Input, Modal, Select, Space, Tag, message } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import type { MiaobiStyle } from "../../shared/miaobi";

interface StylePickerProps {
  value: string;
  onChange: (id: string) => void;
}

const NAME_MAX = 20;
const PROMPT_MAX = 500;

function StyleEditor({ styles, onSaved }: { styles: MiaobiStyle[]; onSaved: (s: MiaobiStyle[]) => void }) {
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const custom = styles.filter((s) => !s.builtin);
  const save = async (next: MiaobiStyle[]) => {
    try {
      onSaved(await window.fanpost.miaobiSaveStyles(next));
    } catch (e) {
      message.error("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };
  const add = async () => {
    await save([...styles, { id: "s-" + Date.now().toString(36), name: name.trim(), prompt: prompt.trim(), builtin: false }]);
    setName("");
    setPrompt("");
  };
  return (
    <div className="miaobi-style-editor">
      <div className="miaobi-style-list">
        {styles.map((s) => (
          <div key={s.id} className="miaobi-style-item">
            <b>{s.name}</b>
            {s.builtin ? <Tag>自带</Tag> : <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={"删除" + s.name} onClick={() => void save(styles.filter((x) => x.id !== s.id))} />}
            <span className="muted">{s.prompt}</span>
          </div>
        ))}
      </div>
      <p className="muted">新建一个自己的风格：写清人设、语气和习惯用法，例如「十年 HR，说话直接，爱用真实案例，结尾给一条行动建议」。{custom.length ? "" : "自带的四种不能改，可以照着写。"}</p>
      <Input placeholder="风格名称，例如：HR 老张" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
      <Input.TextArea placeholder="人设和写作要求" maxLength={PROMPT_MAX} showCount autoSize={{ minRows: 3, maxRows: 6 }} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <Button icon={<PlusOutlined />} disabled={!name.trim() || !prompt.trim()} onClick={() => void add()}>添加风格</Button>
    </div>
  );
}

export function MiaobiStylePicker({ value, onChange }: StylePickerProps) {
  const [styles, setStyles] = useState<MiaobiStyle[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    window.fanpost.miaobiStyles().then(setStyles).catch((e) => message.error("读取写作风格失败：" + String(e)));
  }, []);
  const onSaved = (next: MiaobiStyle[]) => {
    setStyles(next);
    if (value && !next.some((s) => s.id === value)) onChange("");
  };
  return (
    <Space.Compact className="miaobi-style">
      <Select
        value={value}
        onChange={onChange}
        options={[{ value: "", label: "不指定（通用公众号风格）" }, ...styles.map((s) => ({ value: s.id, label: s.name }))]}
        popupMatchSelectWidth={false}
      />
      <Button onClick={() => setOpen(true)}>管理</Button>
      <Modal title="写作风格" open={open} onCancel={() => setOpen(false)} footer={null} destroyOnHidden>
        <StyleEditor styles={styles} onSaved={onSaved} />
      </Modal>
    </Space.Compact>
  );
}
