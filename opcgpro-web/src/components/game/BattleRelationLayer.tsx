"use client";

import { useReducedVisualEffects } from "@/hooks/useVisualEffects";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import AttributeAttackEffect from "@/components/game/AttributeAttackEffect";
import { getCard } from "@/data/CardLoader";
import {
  ATTACK_ATTRIBUTE_THEMES,
  composeAttackTheme,
  normalizeAttackAttributes,
  type AttackAttribute,
} from "@/lib/attackAttributeEffects";
import { useLayoutQuarterTurn } from "@/components/ui/ResponsiveScope";
import { viewportRectToLayerBounds } from "@/lib/stageGeometry";
import { useGameStore, type PlayerView } from "@/store/gameStore";

interface Point {
  x: number;
  y: number;
}

interface Combatant {
  id: string;
  name: string;
  power: number;
  side: "my" | "opponent";
  attributes: AttackAttribute[];
}

function findCombatant(id: string | null, my: PlayerView | null, opponent: PlayerView | null): Combatant | null {
  if (!id) return null;

  for (const [side, player] of [["my", my], ["opponent", opponent]] as const) {
    if (!player) continue;
    if (player.leaderId === id) {
      const card = getCard(player.leaderNumber);
      return {
        id,
        name: card?.name ?? "领袖",
        power: player.leaderPower,
        side,
        attributes: normalizeAttackAttributes(card?.property),
      };
    }
    const fieldCard = player.fieldCards.find((card) => card.id === id);
    if (fieldCard) {
      const card = getCard(fieldCard.number);
      return {
        id,
        name: card?.name ?? "角色",
        power: fieldCard.powerCurrent,
        side,
        attributes: normalizeAttackAttributes(card?.property),
      };
    }
  }

  return null;
}

function cardCenter(
  layer: HTMLElement,
  cardId: string,
  rotateQuarterTurn: boolean,
): Point | null {
  const stage = layer.parentElement;
  if (!stage) return null;

  const card = Array.from(stage.querySelectorAll<HTMLElement>("[data-battle-card-id]"))
    .find((element) => element.dataset.battleCardId === cardId);
  if (!card) return null;

  const bounds = viewportRectToLayerBounds({
    layerRect: layer.getBoundingClientRect(),
    layerWidth: layer.clientWidth,
    layerHeight: layer.clientHeight,
    rotateQuarterTurn,
  }, card.getBoundingClientRect());

  return {
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2,
  };
}

function attackPath(source: Point, target: Point) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / distance;
  const uy = dy / distance;
  const edgePadding = Math.min(42, distance * 0.16);
  const start = { x: source.x + ux * edgePadding, y: source.y + uy * edgePadding };
  const end = { x: target.x - ux * edgePadding, y: target.y - uy * edgePadding };
  const bend = Math.min(68, distance * 0.14) * (source.x <= target.x ? 1 : -1);
  const control = {
    x: (start.x + end.x) / 2 - uy * bend,
    y: (start.y + end.y) / 2 + ux * bend,
  };

  return `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`;
}

function powerLabel(value: number) {
  return value.toLocaleString("zh-CN");
}

/**
 * 在牌桌设计画布内连接攻击者与当前有效目标。
 * battle 快照持续存在时保留流动轨迹；阻挡者替换目标后，轨迹自动改向。
 */
export default function BattleRelationLayer() {
  const layerRef = useRef<HTMLDivElement>(null);
  const previousRouteRef = useRef("");
  const rotateQuarterTurn = useLayoutQuarterTurn();
  const battle = useGameStore((state) => state.battle);
  const my = useGameStore((state) => state.my);
  const opponent = useGameStore((state) => state.opponent);
  const tick = useGameStore((state) => state.tick);
  const reduceMotion = useReducedVisualEffects();
  const [points, setPoints] = useState<{ source: Point; target: Point } | null>(null);

  const attacker = useMemo(
    () => findCombatant(battle?.attackerCardId ?? null, my, opponent),
    [battle?.attackerCardId, my, opponent],
  );

  const originalTargetId = useMemo(() => {
    if (!battle || !attacker) return null;
    if (!battle.targetIsLeader) return battle.targetCardId;
    return attacker.side === "my" ? opponent?.leaderId ?? null : my?.leaderId ?? null;
  }, [attacker, battle, my?.leaderId, opponent?.leaderId]);

  const effectiveTargetId = battle?.blockerCardId ?? originalTargetId;
  const target = useMemo(
    () => findCombatant(effectiveTargetId, my, opponent),
    [effectiveTargetId, my, opponent],
  );
  const isBlocked = Boolean(battle?.blockerCardId);
  const routeKey = battle && effectiveTargetId
    ? `${battle.attackerCardId}:${effectiveTargetId}`
    : "";

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer || !battle || !effectiveTargetId) {
      previousRouteRef.current = "";
      setPoints(null);
      return;
    }

    if (previousRouteRef.current !== routeKey) {
      previousRouteRef.current = routeKey;
      setPoints(null);
    }

    let frame = 0;
    const update = () => {
      const source = cardCenter(layer, battle.attackerCardId, rotateQuarterTurn);
      const targetPoint = cardCenter(layer, effectiveTargetId, rotateQuarterTurn);
      setPoints(source && targetPoint ? { source, target: targetPoint } : null);
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    scheduleUpdate();
    window.addEventListener("resize", scheduleUpdate);
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(layer);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleUpdate);
      observer.disconnect();
    };
  }, [battle, effectiveTargetId, rotateQuarterTurn, routeKey, tick]);

  // 卡牌横置动画会改变可见外形；在声明/阻挡快照渲染完成后再校准一次端点。
  useEffect(() => {
    if (!battle) return;
    const timeout = window.setTimeout(() => {
      const layer = layerRef.current;
      if (!layer || !effectiveTargetId) return;
      const source = cardCenter(layer, battle.attackerCardId, rotateQuarterTurn);
      const targetPoint = cardCenter(layer, effectiveTargetId, rotateQuarterTurn);
      if (source && targetPoint) setPoints({ source, target: targetPoint });
    }, 760);
    return () => window.clearTimeout(timeout);
  }, [battle, effectiveTargetId, rotateQuarterTurn, tick]);

  const path = points ? attackPath(points.source, points.target) : "";
  const attackerPower = attacker && battle ? attacker.power + battle.attackerBonus : 0;
  const targetPower = target && battle ? target.power + battle.defenderBonus : 0;
  const attackTheme = composeAttackTheme(attacker?.attributes ?? ["?"]);
  const shouldReduceMotion = Boolean(reduceMotion);

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0 z-30" aria-hidden={!battle}>
      <AnimatePresence>
        {battle && attacker && target && (
          <motion.div
            key={`${battle.attackerCardId}:${originalTargetId ?? "leader"}`}
            role="status"
            aria-live="polite"
            data-battle-summary
            className="absolute left-1/2 top-[322px] z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-orange-200/40 bg-slate-950/95 px-4 py-2 text-xs font-black text-white shadow-2xl shadow-black/70 backdrop-blur"
            initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -5, scale: 0.96 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
          >
            <span className="max-w-40 truncate text-red-200">
              {attacker.side === "my" ? "我方" : "对手"} · {attacker.name}
            </span>
            <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-red-100">
              {powerLabel(attackerPower)}
            </span>
            <span className="flex items-center gap-1" aria-label={`攻击属性 ${attackTheme.label}`}>
              {attackTheme.attributes.map((attribute) => {
                const theme = ATTACK_ATTRIBUTE_THEMES[attribute];
                return (
                  <span
                    key={attribute}
                    className="rounded-full border px-1.5 py-0.5 text-[10px] leading-none shadow-sm"
                    style={{
                      color: theme.accent,
                      borderColor: `${theme.primary}70`,
                      backgroundColor: `${theme.secondary}28`,
                    }}
                  >
                    {theme.label}
                  </span>
                );
              })}
            </span>
            <span className="text-base text-orange-300">⚔</span>
            <span className="max-w-40 truncate text-amber-100">
              {target.side === "my" ? "我方" : "对手"} · {target.name}
            </span>
            <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-amber-100">
              {powerLabel(targetPower)}
            </span>
            {isBlocked && (
              <span className="rounded-full bg-cyan-400/20 px-2 py-0.5 text-[10px] text-cyan-200 ring-1 ring-cyan-300/40">
                阻挡
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <svg className="absolute inset-0 h-full w-full overflow-visible" data-battle-path>
        <AnimatePresence mode="popLayout">
          {points && path && (
            <motion.g key={routeKey}>
              <AttributeAttackEffect
                attributes={attackTheme.attributes}
                path={path}
                reduceMotion={shouldReduceMotion}
              />
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
    </div>
  );
}
