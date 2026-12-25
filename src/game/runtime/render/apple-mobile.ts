/** iPadOS can identify itself as a Mac when requesting desktop websites. */
export function isAppleMobileBrowser(
  browser: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { platform?: string } | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
  if (!browser) return false;
  const agent = browser.userAgent ?? "";
  return /iPad|iPhone|iPod/.test(agent) || (browser.platform === "MacIntel" && (browser.maxTouchPoints ?? 0) > 1);
}
