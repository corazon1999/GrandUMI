import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { chapters, lessonAt, lessonRoom, moveLesson, readProgress, selectChapter } from "../src/components/home/learnCourse.ts";

const paths = [
  ["roll", "roll", "first"],
  ["redraw", "start"],
  ["end", "end"],
  ["card:duck", "play"],
  ["don", "card:captain"],
  ["card:captain", "attack", "card:kid"],
  ["card:duck", "card:bepo"],
  ["card:rush", "card:rush", "card:kid"],
  ["card:doctor", "block", "pass"],
  ["card:brook", "pass"],
  ["card:counter", "counter", "card:captain"],
  ["pass", "take", "trigger"],
  ["card:captain", "effect", "card:duck"],
  ["card:jet", "cost", "card:law"],
  ["card:captain", "card:kid", "don", "card:robin", "card:robin", "card:kid"],
  ["card:captain", "friend", "join", "submit"],
];
const data = ["ST01", "ST02"].flatMap(set => JSON.parse(readFileSync(
  new URL(`../public/data/${set}.json`, import.meta.url), "utf8")));

test("全部 16 章均可用可见卡牌或操作完成，错步不变更局面，中途重载可继续", () => {
  let progress = readProgress(null);
  assert.equal(chapters.length, 16);
  for (const [index, moves] of paths.entries()) {
    progress = selectChapter(progress, index);
    for (const move of moves) {
      const { scene, step } = lessonAt(progress);
      const cards = [...scene.field, ...scene.enemy, ...scene.hand, ...scene.lifeCard ? [scene.lifeCard] : []];
      const controls = [...step.buttons, ...cards.map(c => "card:" + c.key)];
      assert.ok(controls.includes(move), `第 ${index + 1} 章找不到操作 ${move}`);
      for (const { number, cost, power } of cards) {
        const card = data.find(c => c.number === number);
        assert.ok(card);
        assert.equal(cost, card.type === "领航" ? "领航" : card.cost + " 费");
        assert.ok(power >= (Number(card.power) || 0));
        assert.ok(existsSync(new URL(`../public/sprites-thumb/${number.split("-")[0]}/${number}.webp`, import.meta.url)));
      }
      for (const wrong of controls.filter(option => option !== move)) {
        const rejected = moveLesson(progress, wrong);
        assert.equal(rejected.progress, progress);
        assert.ok(rejected.error);
      }
      const result = moveLesson(progress, move, lessonRoom.toLowerCase());
      assert.equal(result.error, "");
      progress = readProgress(JSON.stringify(result.progress));
      assert.deepEqual(lessonAt(progress), lessonAt(result.progress));
    }
    assert.equal(lessonAt(progress).step, undefined);
    assert.ok(progress.completed[index]);
    const retry = selectChapter(progress, index, true);
    assert.equal(lessonAt(retry).position, 0);
    assert.ok(retry.completed[index]);
  }
  assert.ok(progress.completed.every(Boolean));
});

function run(current, count) {
  let record = selectChapter(readProgress(null), current);
  for (const move of paths[current].slice(0, count)) record = moveLesson(record, move).progress;
  return record;
}

test("付费、赋予、反击与生命触发会真实改变教学卡位和数值", () => {
  const play = lessonAt(run(3)).scene;
  assert.equal(play.active, 0);
  assert.equal(play.rest, 1);
  assert.equal(play.field[1].key, "duck");
  assert.ok(!play.hand.some(c => c.key === "duck"));
  assert.equal(lessonAt(run(4)).scene.field[0].power, 6000);
  const counter = lessonAt(run(9)).scene;
  assert.ok(counter.field[0].power > counter.enemy[0].power);
  const damage = lessonAt(run(11, 2)).scene;
  assert.equal(damage.life, 1);
  assert.equal(damage.lifeCard.key, "sniper");
  assert.equal(lessonAt(run(11)).scene.field[1].key, "sniper");
  assert.equal(lessonAt(run(14, 2)).scene.enemyLife, 0);
  assert.equal(run(14, 2).completed[14], false);
  assert.equal(run(14).completed[14], true);
});

test("联机演练校验房间码，切章可保留未完成步骤，损坏存档不会越界", () => {
  const record = run(15, 3);
  const back = selectChapter(selectChapter(record, 0), 15);
  assert.equal(lessonAt(back).position, 3);
  for (const code of ["", "111111", "UMI641"]) assert.ok(moveLesson(back, "submit", code).error);
  assert.ok(moveLesson(back, "submit", " " + lessonRoom + " ").progress.completed[15]);
  for (const raw of ["null", "{", '{"current":100,"positions":[-1,8,1.5],"completed":["yes"]}']) {
    assert.deepEqual(readProgress(raw), readProgress(null));
  }
});
