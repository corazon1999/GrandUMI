"use client";

import { useState } from "react";
import ChangelogModal from "./ChangelogModal";
import { LATEST_CHANGELOG } from "@/data/changelog";
import { ChangelogDateContext } from "./ChangelogDateContext";

/** 使用真实更新日志检查长内容的滚动、触控与关闭行为。 */
export default function ChangelogLayoutVerification() {
  const [open, setOpen] = useState(true);
  return (
    <main className="h-dvh overflow-hidden">
      <ChangelogDateContext.Provider value={LATEST_CHANGELOG.date}>
        <ChangelogModal open={open} onClose={() => setOpen(false)} />
      </ChangelogDateContext.Provider>
    </main>
  );
}
