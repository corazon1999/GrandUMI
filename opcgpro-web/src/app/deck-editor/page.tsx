import { redirect } from "next/navigation";

export default async function LegacyDeckEditorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const received = await searchParams;
  const query = new URLSearchParams({ view: "builder" });
  for (const key of ["new", "leader", "template"]) {
    const value = received[key];
    if (typeof value === "string" && value.length <= 80) query.set(key, value);
  }
  redirect("/home?" + query);
}
