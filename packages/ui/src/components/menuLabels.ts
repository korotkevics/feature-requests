/**
 * Menu path -> label resolution for the app shell.
 *
 * Used by the long-press suggestion capture: the pressed spot's breadcrumb
 * starts with the app label, so nested routes (e.g. /us-observer/ticker/AAPL)
 * must still resolve to their app ('US Observer') instead of the document title.
 */

export interface MenuItem {
  path: string;
  label: string;
  icon: string;
  subgroup?: string;
}

export interface MenuGroupDef {
  name: string;
  items: MenuItem[];
}

/**
 * Resolves a location path to its menu label. An exact menu path wins;
 * otherwise the longest menu-path prefix wins ('/us-observer' covers
 * '/us-observer/ticker/AAPL'). '/' matches only exactly — every path
 * starts with '/'. Falls back to `fallback` when nothing matches.
 */
export function getAppLabel(path: string, groups: MenuGroupDef[], fallback: string): string {
  if (path === '/') {
    for (const group of groups) {
      const root = group.items.find((i) => i.path === '/');
      if (root) return root.label;
    }
    return fallback;
  }
  let best: MenuItem | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      if (item.path === '/') continue;
      if (path === item.path || path.startsWith(item.path + '/')) {
        if (!best || item.path.length > best.path.length) best = item;
      }
    }
  }
  return best ? best.label : fallback;
}
