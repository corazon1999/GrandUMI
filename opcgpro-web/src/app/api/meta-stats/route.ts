import { backendBaseUrl } from "@/lib/backendBaseUrl";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = backendBaseUrl(request);
  try {
    const endpoint = url.searchParams.get("section") === "publicDecks" ? "/meta-decks" : "/meta-stats";
    const upstream = await fetch(new URL(endpoint + url.search, base), {
      cache: "no-store",
      signal: request.signal,
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control":
          endpoint === "/meta-stats" && upstream.ok && url.searchParams.has("version")
            ? "public, max-age=3600"
            : "no-store",
      },
    });
  } catch {
    return Response.json({ error: "统计服务暂时不可用" }, { status: 503 });
  }
}
