import { createRoot } from "react-dom/client";
import Studio from "./Studio";

const root = createRoot(document.getElementById("studio")!);
async function currentAccount(): Promise<string> {
  const response = await fetch("./access", { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (response.status === 401) return "";
  if (!response.ok) throw new Error("管理会话校验失败，请重试。");
  return (await response.json()).account;
}

async function mount() {
  const account = await currentAccount();
  async function checkAccess() {
    if (await currentAccount() !== account) {
      root.unmount();
      window.parent.location.reload();
      throw new Error("管理会话已失效，请重新登录。");
    }
  }
  if (!account) return window.parent.location.reload();
  root.render(<Studio account={account} checkAccess={checkAccess}/>);
  // 另一个标签页退出或账号权限变更时，清除当前工作区。
  const recheck = () => {
    if (!document.hidden) void checkAccess().catch(() => {});
  };
  window.addEventListener("pageshow", recheck);
  document.addEventListener("visibilitychange", recheck);
  window.setInterval(recheck, 60000);
}
void mount().catch(() => root.render(<p>无法验证管理会话，请刷新后重试。</p>));
