"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";
import type { PlayerSnapshot } from "@/types/net";
import DonFace from "./DonFace";

const zones = { deck: "咚卡组", active: "活跃", rest: "休息", attached: "依附" };

export default function DonPileDetail({ faces, side }: {
  faces: NonNullable<PlayerSnapshot["donFaces"]>;
  side: "my" | "opponent";
}) {
  const [open, setOpen] = useState(false);
  const title = (side === "my" ? "我方" : "对方") + "咚卡外观";
  return (
    <>
      <button type="button" aria-label={"查看" + title} aria-haspopup="dialog"
        className="absolute inset-0 z-40 flex items-end justify-center pb-1 text-xs font-bold text-white hover:ring-2 hover:ring-white"
        onClick={e => { e.stopPropagation(); setOpen(true); }}>
        <span className="rounded bg-black/80 px-1.5 py-0.5">查看</span>
      </button>
      <Modal open={open} title={title} onClose={() => setOpen(false)}>
        {(Object.keys(zones) as Array<keyof typeof zones>).map(zone => {
          const ids = faces[zone];
          if (typeof ids !== "string" || !ids) return null;
          return (
            <section key={zone} className="mb-3">
              <h3 className="mb-1 font-bold">{zones[zone]} · {ids.length} 张</h3>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(ids.slice(0, 50), (id, i) => (
                  <div className="w-20" key={i}>
                    {/^\d$/.test(id) ? <DonFace id={id} /> : "默认外观"}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </Modal>
    </>
  );
}
