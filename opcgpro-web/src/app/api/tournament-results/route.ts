import { backendBaseUrl } from "@/lib/backendBaseUrl";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const source = new URL(request.url).searchParams;
  const target = new URL("/tournament-results", backendBaseUrl(request));
  for (const key of ["id", "stage", "page"]) {
    const value = source.get(key);
    if (value !== null) target.searchParams.set(key, value);
  }
  try {
    const response = await fetch(target, { cache: "no-store", signal: request.signal, redirect: "error" });
    if (response.ok && response.headers.get("content-type")?.startsWith("application/json")) {
      return new Response(response.body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
    }
    if ([400, 404].includes(response.status)) return new Response(null, { status: response.status, headers });
  } catch {
    // 不向访客转发后端错误正文和内部地址。
  }
  return Response.json({ error: "赛果服务暂时不可用" }, { status: 503, headers });
}
