"use client";

import { useGameStore } from "@/store/gameStore";
import { useBattleStore } from "@/store/battleStore";
import { useResponsive } from "@/hooks/useResponsive";
import CardItem from "@/components/ui/CardItem";
import { getGameCard } from "@/data/CardLoader";
import { GameRequest } from "@/net/GameRequest";
import BattleTargetBadge from "@/components/game/BattleTargetBadge";
import LogCardHighlight from "./LogCardHighlight";
import { getBattleCardPowerBonus } from "@/lib/battleCardPower";

interface Props {
  side: "my" | "opponent";
}

const slotSizes = {
  sm: "w-[4.5rem] h-[6.3rem]",
  md: "w-[6rem] h-[8.4rem]",
  lg: "w-[8rem] h-[11.2rem]",
};

function EmptyLeader({ label }: { label: string }) {
  return (
    <div className={`${label} relative flex items-center justify-center rounded-md border border-dashed border-sky-200/25 bg-black/20 shadow-inner shadow-black/30`}>
      <span className="text-xs font-black text-slate-600">LEADER</span>
    </div>
  );
}

export default function LeaderCard({ side }: Props) {
  const player = useGameStore((s) => (side === "my" ? s.my : s.opponent));
  const opposingPlayer = useGameStore((s) => (side === "my" ? s.opponent : s.my));
  const isPending = useGameStore((s) => s.isPending);
  const selectedFieldId = useGameStore((s) => s.selectedFieldId);
  const setSelectedField = useGameStore((s) => s.setSelectedField);
  const selectedDonIndex = useGameStore((s) => s.selectedDonIndex);

  const isSelectingTarget = useBattleStore((s) => s.isSelectingTarget);
  const confirmAttackTarget = useBattleStore((s) => s.confirmAttackTarget);
  const battle = useGameStore((s) => s.battle);
  const phase = useGameStore((s) => s.phase);
  const currentTurn = useGameStore((s) => s.currentTurn);
  const { cardSize } = useResponsive();
  const dimensions = slotSizes[cardSize];

  if (!player) {
    return <EmptyLeader label={dimensions} />;
  }

  // 直接按服务端卡牌 ID 判断，兼容观战/回放以及 GM 发起的非当前回合攻击。
  const isAttacker = !!battle && player.leaderId === battle.attackerCardId;
  const attackerBelongsToOpposingPlayer =
    !!battle &&
    !!opposingPlayer &&
    (opposingPlayer.leaderId === battle.attackerCardId ||
      opposingPlayer.fieldCards.some((card) => card.id === battle.attackerCardId));
  const isBattleTarget =
    !!battle &&
    !battle.blockerCardId &&
    battle.targetIsLeader &&
    attackerBelongsToOpposingPlayer;
  const battlePowerBonus = getBattleCardPowerBonus(battle, player.leaderId, "leader");

  const isTargetable = isSelectingTarget && side === "opponent" && !isPending;

  const handleClick = () => {
    if (isPending) return;
    if (isTargetable) {
      confirmAttackTarget({ isLeader: true });
      return;
    }
    // 选中了活跃咚 + 点自己领袖 → 贴咚（依附拟选的张数，#144）
    if (selectedDonIndex !== null && side === "my") {
      GameRequest.attachDon("leader", selectedDonIndex || 1);
      setSelectedField(player.leaderId);
      return;
    }
    if (side === "my") {
      setSelectedField(selectedFieldId === player.leaderId ? null : player.leaderId);
    }
  };

  const leader = getGameCard(player.leaderNumber, player.spriteMap);
  if (!leader) {
    return (
      <div className={`${dimensions} relative flex items-center justify-center rounded-md border border-dashed border-sky-200/25 bg-black/20 shadow-inner shadow-black/30`}>
        <span className="text-[10px] text-gray-500">{player.leaderNumber}</span>
      </div>
    );
  }

  return (
    <div
      data-battle-card-id={player.leaderId}
      className={[
        dimensions,
        "relative",
        isAttacker ? (side === "my" ? "battle-attacker-lunge-up" : "battle-attacker-lunge-down") : "",
        isBattleTarget ? "battle-target-impact" : "",
      ].join(" ")}
    >
      <LogCardHighlight id={player.leaderId} number={player.leaderNumber} tapped={player.leaderTapped} />
      {isAttacker && (
        <span className="battle-attack-label pointer-events-none absolute -top-3 left-1/2 z-30 -translate-x-1/2 rounded bg-red-600 px-1.5 text-[10px] font-black text-white shadow">
          攻击
        </span>
      )}
      <BattleTargetBadge
        phase={phase}
        isBattleTarget={isBattleTarget}
        isBlocker={false}
      />
      <CardItem
        card={leader}
        size={cardSize}
        isSelected={(side === "my" && selectedFieldId === player.leaderId) || isTargetable}
        isTapped={player.leaderTapped}
        battleHighlight={isAttacker ? "attacker" : isBattleTarget ? "target" : undefined}
        attachedDonCount={player.leaderAttachedDon}
        powerBuff={player.leaderPower + battlePowerBonus - (leader.power ?? 0) - player.leaderAttachedDon * 1000}
        hideCost
        showKeywordFx
        gainedKeywords={player.leaderGainedKeywords}
        attackState={
          player.leaderCannotAttack
            ? "blocked"
            : side === "my" && currentTurn && player.leaderCanAttack
              ? "can"
              : "none"
        }
        oncePerTurnEffectAvailable={player.leaderOncePerTurnEffectAvailable}
        onClick={handleClick}
      />
      {player.leaderEnterEffectNullified && (
        <div
          title="【登场时】效果无效"
          className="pointer-events-none absolute -bottom-2 -right-2 z-40 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/90 text-rose-300 shadow-lg ring-2 ring-rose-400/70"
        >
          <span className="text-[13px] leading-none">🚫</span>
        </div>
      )}
      {isTargetable && (
        <div className="pointer-events-none absolute -right-2 -top-2 h-5 w-5 animate-pulse rounded-full bg-red-500 shadow-lg shadow-red-500/50" />
      )}
      {selectedDonIndex !== null && side === "my" && !isPending && (
        <div className="pointer-events-none absolute -left-2 -top-2 flex h-6 min-w-6 animate-pulse items-center justify-center rounded-full bg-yellow-300 px-1 shadow-lg shadow-yellow-300/50">
          <span className="text-[10px] font-black text-black">+{selectedDonIndex}</span>
        </div>
      )}
    </div>
  );
}
