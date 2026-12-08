export function tournamentHref(id?: string) {
  const params = new URLSearchParams({ view: "tournaments" });
  if (id) params.set("tournament", id);
  return "/home?" + params;
}
