"use client";

import { motion } from "framer-motion";
import { clsx } from "clsx";
import type { DonState } from "@/types/game";
import DonFace from "../collection/DonFace";

interface Props {
  state: DonState;
  face?: string;
  isSelected?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  size?: "sm" | "md" | "lg";
}

const sizeClass = {
  sm: "w-[4.5rem] h-[6.3rem]",
  md: "w-[6rem] h-[8.4rem]",
  lg: "w-[8rem] h-[11.2rem]",
};

const restSizeClass = {
  sm: "w-[6.3rem] h-[4.5rem]",
  md: "w-[8.4rem] h-[6rem]",
  lg: "w-[11.2rem] h-[8rem]",
};

const textClass = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
};

const stateStyle: Record<DonState, string> = {
  deck: "border-sky-500/70 bg-gradient-to-br from-sky-950 via-blue-950 to-slate-950 text-sky-200",
  active: "border-yellow-100 bg-yellow-300 text-black cursor-pointer hover:shadow-lg hover:shadow-yellow-300/40",
  // #187 休息槽咚卡改深靛蓝，与活跃态黄色对比更鲜明
  rest: "border-indigo-400 bg-indigo-800 text-indigo-100 opacity-90",
  attached: "border-amber-200 bg-amber-500 text-black",
};

export default function DonCardItem({
  state,
  isSelected = false,
  onClick,
  disabled = false,
  size = "md",
  face,
}: Props) {
  return (
    <motion.div
      className={clsx(
        state === "rest" ? restSizeClass[size] : sizeClass[size],
        "relative shrink-0 overflow-hidden rounded-md border-2 shadow-xl shadow-black/35 transition-all",
        stateStyle[state],
        isSelected && "ring-2 ring-white",
        disabled && "pointer-events-none",
      )}
      onClick={disabled ? undefined : onClick}
      whileHover={state === "active" && !disabled ? { scale: 1.03 } : undefined}
      whileTap={state === "active" && !disabled ? { scale: 0.97 } : undefined}
      title={`DON ${state}`}
    >
      {face && /^\d$/.test(face) ? (
        <DonFace id={face} sideways={state === "rest"} />
      ) : (
        <>
          <div className="absolute inset-2 rounded border border-current/25" />
          <div className="flex h-full w-full items-center justify-center px-2">
            <span
              className={clsx(
                "font-black leading-none tracking-normal",
                textClass[size],
                state === "rest" && "rotate-90",
              )}
            >
              DON
            </span>
          </div>
        </>
      )}
    </motion.div>
  );
}
