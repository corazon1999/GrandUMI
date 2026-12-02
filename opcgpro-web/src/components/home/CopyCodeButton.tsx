"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { showMessage } from "@/components/ui/MessageBox";
import styles from "./Lobby.module.css";

export default function CopyCodeButton({ code, label }: { code: string | null; label: string }) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copied = Boolean(code && copiedCode === code);

  useEffect(() => {
    if (!copiedCode) return;
    const timer = window.setTimeout(() => setCopiedCode(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedCode]);

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
    } catch {
      showMessage("请选中代码手动复制", "info");
    }
  }

  return (
    <button type="button" disabled={!code} onClick={copy} className={styles.iconButton}
      aria-label={label} title={copied ? "已复制" : label}>
      {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
      <span className="sr-only" role="status">{copied ? "已复制" : ""}</span>
    </button>
  );
}
