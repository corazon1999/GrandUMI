export interface PublishedMetaDeck {
  title: string;
  leader: string;
  signature: string;
  cards: string[] | null;
}
export async function publishedMetaDecks(
  leader: string,
  signature?: string,
  signal?: AbortSignal,
): Promise<PublishedMetaDeck[]> {
  const params = new URLSearchParams({ section: "publicDecks", leader });
  if (signature) params.set("signature", signature);
  const res = await fetch("/api/meta-stats?" + params, { cache: "no-store", signal });
  if (!res.ok) throw Error("公开牌表暂时不可用。");
  return res.json();
}
export function publishedDeckLink(leader: string, signature: string) {
  return "/home?" + new URLSearchParams({ view: "builder", leader, template: "published-" + signature });
}
