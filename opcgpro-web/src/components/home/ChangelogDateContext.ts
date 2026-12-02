"use client";

import { createContext } from "react";

/** 首页与详情使用同一北京时间日期，跨日后由首页刷新。 */
export const ChangelogDateContext = createContext<string | undefined>(undefined);
