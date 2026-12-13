"use client";

import { useState } from "react";
import AdvancedCardFilters, { withoutAdvanced, type AdvancedFilterProps } from "@/components/ui/AdvancedCardFilters";
import Modal from "@/components/ui/Modal";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/ui/SiteChrome";
import { advancedChips } from "@/lib/advancedCardSearch";
import styles from "./Builder.module.css";

export default function DeckAdvancedSearch({ count, ...fields }: AdvancedFilterProps & { count: number }) {
  const [open, setOpen] = useState(false);
  const active = advancedChips(fields.filters).length + Number(fields.trigger);
  return (
    <>
      <button type="button" className={styles.chip} data-active={active > 0} aria-haspopup="dialog"
        onClick={() => setOpen(true)}>
        高级搜索{active > 0 && <b>{active}</b>}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="高级搜索" size="w900"
        subtitle="与牌池中的快捷筛选同时生效"
        footer={<>
          <button type="button" className={BTN_SECONDARY + " mr-auto"} onClick={() => {
            fields.onChange(withoutAdvanced(fields.filters));
            fields.onTriggerChange(false);
          }}>重置高级条件</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => setOpen(false)}>查看 {count} 张</button>
        </>}>
        <AdvancedCardFilters {...fields}/>
      </Modal>
    </>
  );
}
