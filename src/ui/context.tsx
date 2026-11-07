import { createContext, useContext } from "react";

export type Locale = "zh-CN" | "en-US";
export const I18n = createContext({ locale: "zh-CN" as Locale, t: (key: string, vars?: Record<string, string | number>): string => key });
export const useI18n = () => useContext(I18n);
