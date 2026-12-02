// 使用已有卡图缓存目录。编码参数变化时更新目录版本。
export const CATALOG_IMAGE_VARIANTS = [
  { directory: "cards-thumb/catalog-v1/192", width: 192, quality: 46 },
  { directory: "cards-thumb/catalog-v1/256", width: 256, quality: 46 },
  { directory: "cards-thumb/catalog-v1/384", width: 384, quality: 38 },
];

/** 清单首项为正画。未登记的旧卡沿用同卡号的本地标准路径。
 * @param {string} number
 * @param {Record<string, string[]>} manifest
 * @returns {string[]}
 */
export function cardArtPaths(number, manifest) {
  const paths = manifest[number];
  if (paths?.length) return paths;
  const set = number.split("-")[0].toLowerCase();
  return [`/cards/${set}/${number}.png`];
}
