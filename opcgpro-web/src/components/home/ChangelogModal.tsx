"use client";

import Modal from "@/components/ui/Modal";
import { BTN_PRIMARY } from "@/components/ui/SiteChrome";
import { useContext } from "react";
import { ChangelogDateContext } from "./ChangelogDateContext";
import {
  getRecentChangelog,
  type ChangelogCategory,
} from "@/data/changelog";

interface Props {
  open: boolean;
  entryId?: string;
  onClose: () => void;
}

const CATEGORY_STYLE: Record<ChangelogCategory, string> = {
  新增: "border-success/30 bg-success/10 text-success",
  修复: "border-error/30 bg-error/10 text-error",
  优化: "border-tcg-blue/30 bg-tcg-blue/10 text-tcg-blue",
};

export default function ChangelogModal({ open, onClose, entryId }: Props) {
  const today = useContext(ChangelogDateContext);
  const recent = getRecentChangelog(today);
  const entries = entryId ? recent.filter((entry) => entry.id === entryId) : recent;
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="CHANGELOG · RELEASES" title="更新日志"
      size="w680"
      mobileSheet
      footer={
        <button type="button" onClick={onClose} className={BTN_PRIMARY + " min-h-11! px-6"}>
          知道了
        </button>
      }
    >
      <div className="max-h-[65cqh] space-y-6 overflow-y-auto pr-2">
        {entries.length === 0 && <p className="text-sm text-on-surface-muted">{entryId ? "这条更新已超出展示期限。" : "近 30 天暂无更新。"}</p>}
        {entries.map((entry, index) => (
          <section
            key={entry.id}
            className={
              index === 0
                ? "rounded-xl border border-primary/30 bg-primary-tint p-4"
                : "border-t border-outline pt-5"
            }
          >
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-on-surface">{entry.title}</h3>
                  {entry.id === recent[0]?.id && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-on-primary">
                      最新
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-on-surface-muted">{entry.date}</p>
              </div>
              <span className="rounded-md border border-outline bg-surface-subtle px-2 py-1 font-mono text-xs text-primary">
                v{entry.version}
              </span>
            </div>

            <div className="space-y-4">
              {entry.sections.map((section) => (
                <div key={section.category} className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 shrink-0 rounded border px-2 py-0.5 text-[11px] font-bold ${CATEGORY_STYLE[section.category]}`}
                  >
                    {section.category}
                  </span>
                  <ul className="min-w-0 space-y-2 text-sm leading-6 text-on-surface">
                    {section.items.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="text-on-surface-muted">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

    </Modal>
  );
}
