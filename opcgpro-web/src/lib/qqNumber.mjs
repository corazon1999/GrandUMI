export const QQ_MIN_LENGTH = 5;
export const QQ_MAX_LENGTH = 12;

/** @param {unknown} value @param {number=} index */
export function normalizeQq(value, index) {
  let candidate;
  if (typeof value === "string") {
    candidate = value.trim().normalize("NFKC");
  } else if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    candidate = String(value);
  } else {
    throw new Error(`${index ? `第 ${index} 条` : ""}QQ 必须是字符串或安全整数。`);
  }
  if (!new RegExp(`^[0-9]{${QQ_MIN_LENGTH},${QQ_MAX_LENGTH}}$`).test(candidate)) {
    throw new Error(`${index ? `第 ${index} 条` : ""}QQ 必须是 ${QQ_MIN_LENGTH}–${QQ_MAX_LENGTH} 位纯数字。`);
  }
  return candidate;
}
