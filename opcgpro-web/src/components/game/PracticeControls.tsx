"use client";

import { useState } from "react";
import { useGamePortrait } from "@/components/ui/ResponsiveScope";
import { GameRequest } from "@/net/GameRequest";
import type { PracticeSnapshot } from "@/types/net";

const button = "min-h-11 rounded border border-white/20 px-2.5 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-45";

export default function PracticeControls({ practice, disabled, onExit }: {
  practice: PracticeSnapshot;
  disabled: boolean;
  onExit: () => void;
}) {
  const portrait = useGamePortrait();
  const [expanded, setExpanded] = useState(false);
  const [stepInput, setStepInput] = useState("");
  const selectedStep = Number(stepInput);
  const canRewind = stepInput !== "" && Number.isInteger(selectedStep) &&
    selectedStep >= 0 && selectedStep < practice.step;

  if (portrait && !expanded) {
    return (
      <button type="button" data-solo-tools className={button + " fixed z-[120] bg-slate-900"}
        aria-expanded={false} onClick={() => setExpanded(true)}>练习</button>
    );
  }

  return (
    <aside
      aria-label="单人练习"
      className="fixed z-[120] flex flex-wrap items-center gap-1 rounded-lg border border-white/20 bg-[#221a2c]/95 p-1.5 text-white shadow-lg"
      style={{
        top: "calc(.5rem + var(--layout-safe-top, 0px))",
        left: "calc(.5rem + var(--layout-safe-left, 0px))",
        maxWidth: "calc(100% - 1rem - var(--layout-safe-left, 0px) - var(--layout-safe-right, 0px))",
      }}
    >
      {portrait && <button type="button" className={button} onClick={() => setExpanded(false)}>收起</button>}
      {([0, 1] as const).map((seat) => (
        <button
          key={seat}
          type="button"
          aria-pressed={practice.seat === seat}
          className={button + " aria-pressed:bg-violet-700"}
          disabled={disabled}
          onClick={() => GameRequest.practiceControl("seat", seat)}
        >
          {seat === 0 ? "一号位" : "二号位"}
        </button>
      ))}
      <span className="px-1 text-xs tabular-nums" aria-live="polite">第 {practice.step} 步</span>
      <button
        type="button"
        className={button}
        disabled={disabled || practice.step === 0}
        onClick={() => GameRequest.practiceControl("rewind", practice.step - 1)}
      >
        上一步
      </button>
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled && canRewind && GameRequest.practiceControl("rewind", selectedStep)) setStepInput("");
        }}
      >
        <input
          className="h-11 w-16 rounded border border-white/30 bg-black/20 px-2 text-sm"
          type="number"
          min={0}
          max={Math.max(0, practice.step - 1)}
          value={stepInput}
          onChange={(event) => setStepInput(event.target.value)}
          aria-label="回溯步骤"
          placeholder="步数"
          disabled={disabled || practice.step === 0}
        />
        <button type="submit" className={button} disabled={disabled || !canRewind}>回溯</button>
      </form>
      <button type="button" className={button} onClick={onExit}>退出练习</button>
    </aside>
  );
}
