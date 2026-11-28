import { useState } from "react";
import { Input, Modal, message } from "antd";
import type { Account, AppData } from "../../shared/types";
import { REMARK_MAX, accountWho } from "../../shared/accounts";

export function useAccountActions({ setData, onRemoved }: { setData: (d: AppData) => void; onRemoved: (id: string) => Promise<void> }) {
  const [editing, setEditing] = useState<Account>();
  const [remark, setRemark] = useState("");
  const [removing, setRemoving] = useState<Account>();
  const openEdit = async (a: Account) => {
    await window.fanpost.hideBrowser();
    setRemark(a.remark || "");
    setEditing(a);
  };
  const openRemove = async (a: Account) => {
    await window.fanpost.hideBrowser();
    setRemoving(a);
  };
  const saveRemark = async () => {
    if (!editing) return;
    try {
      setData(await window.fanpost.updateAccount(editing.id, { remark }));
      setEditing(undefined);
    } catch (error) {
      message.error("保存备注失败：" + (error instanceof Error ? error.message : String(error)));
    }
  };
  const confirmRemove = async () => {
    if (!removing) return;
    const id = removing.id;
    setRemoving(undefined);
    try {
      await onRemoved(id);
      setData(await window.fanpost.removeAccount(id));
      message.success("已删除账号并清除本机登录数据");
    } catch (error) {
      message.error("删除失败：" + (error instanceof Error ? error.message : String(error)));
    }
  };
  const modals = (
    <>
      <Modal title={editing ? "备注 · " + accountWho(editing) : ""} open={!!editing} okText="保存" cancelText="取消" onOk={() => void saveRemark()} onCancel={() => setEditing(undefined)} destroyOnHidden>
        <p className="muted modal-tip">同平台有多个账号时用来区分，比如“主号”“门店号”。留空则显示平台读取到的昵称。</p>
        <Input autoFocus value={remark} maxLength={REMARK_MAX} showCount placeholder={editing?.name} onChange={(e) => setRemark(e.target.value)} onPressEnter={() => void saveRemark()} />
      </Modal>
      <Modal
        title={removing ? "删除 " + accountWho(removing) + "？" : ""}
        open={!!removing}
        okText="删除并清除登录"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        onOk={() => void confirmRemove()}
        onCancel={() => setRemoving(undefined)}
      >
        <p className="modal-tip">会同时删除该账号的发布记录，并清除本机保存的登录 Cookie。平台上的账号本身不受影响，以后可重新扫码添加。</p>
      </Modal>
    </>
  );
  return { openEdit, openRemove, modals };
}
