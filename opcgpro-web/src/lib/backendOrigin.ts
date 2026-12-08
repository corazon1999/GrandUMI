/**
 * 浏览器请求环境后端的入口。
 * 本地开发一律走同源反代（next.config.ts 的 rewrites 已把 /backend 指到环境后端），
 * 这样不会有跨域拦截，登录态也随本机域名的 Cookie 生效。
 * 只有显式配置 NEXT_PUBLIC_BACKEND_ORIGIN 时才直连，供确实需要跨域的联调场景使用。
 */
const BACKEND_ORIGIN = (process.env.NEXT_PUBLIC_BACKEND_ORIGIN ?? "").replace(/\/+$/, "");

export function backendUrl(path: string): string {
  return BACKEND_ORIGIN ? `${BACKEND_ORIGIN}${path}` : path;
}
