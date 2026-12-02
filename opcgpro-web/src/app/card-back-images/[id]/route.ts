import { backendBaseUrl } from "@/lib/backendBaseUrl";

const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) return new Response(null, { status: 404 });

  let upstream: Response;
  try {
    upstream = await fetch(`${backendBaseUrl(request)}/card-back-images/${id}`, { cache: "no-store" });
  } catch {
    return new Response(null, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) return new Response(null, { status: upstream.status });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Cache-Control": upstream.headers.get("cache-control") ?? IMMUTABLE_CACHE,
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
