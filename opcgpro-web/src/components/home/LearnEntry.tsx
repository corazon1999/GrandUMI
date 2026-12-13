"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, RotateCcw, X } from "lucide-react";
import CardArtImage from "@/components/ui/CardArtImage";
import { useNetStore } from "@/store/netStore";
import { UI_BASE_PATH } from "@/lib/uiRelease";
import {
  chapters, commands, lessonAt, moveLesson, readProgress, selectChapter,
  type LearnProgress, type LessonCard,
} from "./learnCourse";
import styles from "./LearnEntry.module.css";

const chapterNo = (index: number) => String(index + 1).padStart(2, "0");

export default function LearnEntry() {
  const account = useNetStore(s => s.loggedIn ? s.account : "");
  return <Course key={account} storageKey={`grandumi.learn.v1.${account ? "player." + account : "guest"}`} />;
}

function Course({ storageKey }: { storageKey: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const activeChapter = useRef<HTMLButtonElement>(null);
  const [progress, setProgress] = useState(() => readProgress(null));
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const { current, completed } = progress;
  const { chapter, position, scene, step } = lessonAt(progress);
  const total = completed.filter(Boolean).length;
  const next = completed.findIndex((done, i) => i > current && !done);
  const resume = next < 0 ? completed.indexOf(false) : next;

  useEffect(() => {
    try { setProgress(readProgress(localStorage.getItem(storageKey))); }
    catch { setSaved(false); }
  }, [storageKey]);

  useEffect(() => {
    if (dialog.current?.open) activeChapter.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);

  function save(record: LearnProgress) {
    setProgress(record);
    setError("");
    setCode("");
    try {
      localStorage.setItem(storageKey, JSON.stringify(record));
      setSaved(true);
    } catch { setSaved(false); }
  }

  function act(move: Parameters<typeof moveLesson>[1]) {
    const result = moveLesson(progress, move, code);
    if (result.error) setError(result.error);
    else save(result.progress);
  }

  function zone(label: string, cards: LessonCard[]) {
    if (!cards.length) return null;
    return (
      <section className={styles.zone} aria-label={label}>
        <b>{label}</b>
        <div className={styles.cards}>
          {cards.map(({ key, number, rested, name, power, cost, note }, index) => (
            <button key={number + index} type="button" className={styles.card}
              disabled={!step} aria-pressed={scene.selected === key}
              data-move={`card:${key}`} onClick={() => act(`card:${key}`)}>
              <span className={styles.art} data-rested={rested}>
                <CardArtImage art={`/sprites/${number.split("-")[0]}/${number}.png`} alt="" draggable={false} />
                {power > 0 && !scene.room && <strong>{power}</strong>}
              </span>
              <span>{name}</span>
              <small>{scene.room ? note : [cost, note || (rested && "休息")].filter(Boolean).join(" · ")}</small>
            </button>
          ))}
        </div>
      </section>
    );
  }

  return (
    <>
      <button type="button" className={styles.entry} aria-haspopup="dialog"
        onClick={() => {
          setError("");
          setCode("");
          dialog.current?.showModal();
          activeChapter.current?.focus();
        }}>
        <BookOpen size={21} aria-hidden />
        <strong>新手互动教学</strong>
        <span>{total} / {chapters.length} 章</span>
        <ArrowRight size={18} aria-hidden />
      </button>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="learn-title">
        <header className={styles.top}>
          <h2 id="learn-title">新手互动教学</h2>
          <span>已完成 {total} / {chapters.length}</span>
          <progress max={chapters.length} value={total} aria-label="通关进度" />
          <button type="button" onClick={() => dialog.current?.close()} aria-label="关闭教学"><X size={20} /></button>
        </header>
        <div className={styles.layout}>
          <nav className={styles.toc} aria-label="教学章节">
            {chapters.map(({ title }, i) => (
              <button key={title} type="button" aria-current={i === current ? "step" : undefined}
                ref={i === current ? activeChapter : null}
                onClick={() => save(selectChapter(progress, i))}>
                <span>{chapterNo(i)}</span>{title}
                {completed[i] && <Check size={15} aria-label="已完成" />}
              </button>
            ))}
          </nav>
          <div className={styles.lesson}>
            <div className={styles.title}>
              <h3>{chapterNo(current)}　{chapter.title}</h3>
              <span>{step ? `第 ${position + 1} / ${chapter.steps.length} 步` : "本章完成"}</span>
              <button type="button" onClick={() => save(selectChapter(progress, current, true))}>
                <RotateCcw size={15} aria-hidden />重试本章
              </button>
            </div>
            <div className={styles.guide} aria-live="polite">
              <strong>{step ? step.goal : chapter.result}</strong>
              {error && <p role="alert">再试一次　{error}</p>}
            </div>
            <div className={styles.table}>
              <div className={styles.status}>
                <strong>{scene.phase}</strong>
                {!scene.room && !scene.dice && <span>活跃咚 {scene.active}　休息咚 {scene.rest}</span>}
              </div>
              {zone(`对方 · 生命 ${scene.enemyLife}`, scene.enemy)}
              {scene.dice && <div className={styles.dice}>
                {scene.dice.map((score, i) => (
                  <span key={i}>{i === 0 ? "我方" : "对方"} <b>{score ? String.fromCodePoint(0x267f + score) : "?"}</b>
                    {score ? score + " 点" : "待投"}</span>
                ))}
              </div>}
              {zone(`我方 · 生命 ${scene.life}`, scene.field)}
              {scene.lifeCard && zone("生命牌", [scene.lifeCard])}
              {zone(scene.room ? "教学卡组" : "我方手牌", scene.hand)}
            </div>
            <div className={styles.actions}>
              <small>{saved ? "进度保存在本机" : "本机存储不可用，进度仅在当前页面保留"}</small>
              {step ? (
                <form onSubmit={event => {
                  event.preventDefault();
                  if (step.move === "submit") act("submit");
                }}>
                  {step.move === "submit" && <input value={code} onChange={e => setCode(e.target.value)}
                    maxLength={6} autoComplete="off" aria-label="教学房间码" placeholder="6 位房间码" />}
                  {step.buttons.length === 0 && <strong>点击牌面操作</strong>}
                  {step.buttons.map(move => (
                    <button key={move} data-move={move} type={move === "submit" ? "submit" : "button"}
                      onClick={move === "submit" ? undefined : () => act(move)}>{commands[move]}</button>
                  ))}
                </form>
              ) : (
                <>
                  {scene.room && <a href={`${UI_BASE_PATH}/home?view=lobby&mode=friend`}>前往好友模式</a>}
                  {resume >= 0
                    ? <button type="button" onClick={() => save(selectChapter(progress, resume))}>
                        {resume === current + 1 ? "下一章" : `继续第 ${resume + 1} 章`} <ArrowRight size={16} aria-hidden />
                      </button>
                    : <button type="button" onClick={() => dialog.current?.close()}>全部完成，返回练习</button>}
                </>
              )}
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
