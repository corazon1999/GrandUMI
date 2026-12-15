import { backendBaseUrl } from "@/lib/backendBaseUrl";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && !/^[a-f0-9]{32}$/.test(id)) return new Response(null, { headers, status: 400 });
  const target = new URL(id ? "/study-question?id=" + id : "/study-lobby", backendBaseUrl(request));
  try {
    const res = await fetch(target, { redirect: "error", cache: "no-store", credentials: "omit",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]) });
    if (res.status === 404) return new Response(null, { headers, status: 404 });
    if (res.ok && res.headers.get("content-type")?.startsWith("application/json"))
      return Response.json(await res.json(), { headers });
  } catch { /* 保留独立练习入口 */ }
  return new Response(null, { headers, status: 503 });
}
