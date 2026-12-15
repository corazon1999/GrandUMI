import directory from "@/data/cardDirectory.json";
import type { CardTextLanguage } from "./cardReading";
export type Region = Exclude<CardTextLanguage,"zh-CN">;
export type QuestionLanguage = "ja"|"zh-TW";
type Entry = Partial<Record<Region,string[]> & Record<"qaja"|"qazh-TW",number[]>>;
const index:Record<string,Entry>=directory;
export function cardDirectory(number:string) {
  return Object.hasOwn(index,number) ? index[number] : undefined;
}
export function questionCounts(number:string) {
  const record=cardDirectory(number);
  return {ja:record?.qaja?.length || 0,"zh-TW":record?.["qazh-TW"]?.length || 0};
}
export function hasQuestions(number:string) {
  const counts=questionCounts(number);
  return !!(counts.ja || counts["zh-TW"]);
}
