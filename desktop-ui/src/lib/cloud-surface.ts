/**
 * Navigation gate for surfaces across Desktop and Web POS.
 *
 * Web and Desktop share the full POS, KDS, Orders, Reports, and Settings
 * navigation surface end-to-end.
 */
export const DESKTOP_ONLY_ROUTES: readonly string[] = [] as const;

export function isDesktopOnlyRoute(href: string): boolean {
  const path = href.split('?')[0];
  return DESKTOP_ONLY_ROUTES.some((route) => path === route || path.startsWith(`${route}/`));
}

/** True when the route should be hidden for the current runtime. */
export function shouldHideInCloud(href: string, isElectron: boolean): boolean {
  return !isElectron && isDesktopOnlyRoute(href);
}
