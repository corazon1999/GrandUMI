/** 服务端同源代理按运行环境选择固定后端，兼容反向代理转发的站点域名。 */
export function backendBaseUrl(request: Request): string {
  const configured = process.env.CARD_BACK_API_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");

  const host =
    request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() ||
    request.headers.get("host") ||
    new URL(request.url).hostname;
  return host.split(":", 1)[0].toLowerCase() === "test.grand-umi.com"
    ? "http://127.0.0.1:8081"
    : "http://127.0.0.1:8080";
}
