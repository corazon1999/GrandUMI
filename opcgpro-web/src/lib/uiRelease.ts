/** 原生浏览器导航和路由判断与 Next 路由器共用当前构建的前缀。 */
export const UI_BASE_PATH = process.env.NEXT_PUBLIC_UI_BASE_PATH || "";

export function browserRoute() {
  const path = window.location.pathname;
  return UI_BASE_PATH && (path === UI_BASE_PATH || path.startsWith(UI_BASE_PATH + "/"))
    ? path.slice(UI_BASE_PATH.length) || "/"
    : path;
}
