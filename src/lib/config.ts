import fs from "node:fs";

/** إعدادات تطبيق الويندوز. بيكتبها التطبيق نفسه (Electron) مش صفحات الويب، فجهاز تاني على الشبكة مايقدرش يغيرها. */
export type DesktopConfig = { backupDir: string; mirrorDir: string; backupEvery: number; lan: boolean; port: number };
export const isDesktop = () => !!process.env.ASALA_DESKTOP;
export function desktopConfig(): DesktopConfig | null {
  if (!process.env.ASALA_CONFIG) return null;
  try {
    const c = JSON.parse(fs.readFileSync(process.env.ASALA_CONFIG, "utf8")) as Partial<DesktopConfig>;
    return { backupDir: c.backupDir ?? "", mirrorDir: c.mirrorDir ?? "", backupEvery: Math.min(1440, Math.max(5, Number(c.backupEvery) || 60)), lan: !!c.lan, port: Number(c.port) || 4100 };
  } catch { return null; }
}
