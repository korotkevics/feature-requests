/**
 * Convention for location self-identification by micro-frontends:
 * - any element may carry `data-feature="Section Name"` (innermost = most specific)
 * - a page root carries `data-app="App Label"` and usually also `data-feature="Page Name"`
 * The breadcrumb reads outermost-first: "App / Page / Section".
 *
 * The sidebar menu is a separate area (no data-app above it):
 * - the menu container carries `data-menu-area`; each entry `data-menu-item="Label"`,
 *   each collapsible group `data-menu-group="Name"` (all data-driven, so future
 *   entries and groups are covered with no per-item code)
 * - any widget in the menu MAY set `data-menu-title="Title"` for a precise label;
 *   without it the press falls back to its group name (or "Menu")
 *
 * No per-page work is needed for the obvious cases: tab labels, headings,
 * card headers (pie/table titles) and Highcharts titles are picked up
 * automatically as path segments while the target's ancestors are walked.
 */

export interface FeatureLocation {
  app: string | null;
  sections: string[];
}

/** Elements whose own text is a meaningful title, used automatically. */
const TITLE_SELECTOR = 'h1, h2, h3, h4, h5, h6, .card-header, .modal-title';

/** Longest text still treated as a title (a paragraph is not a heading). */
const MAX_TITLE_CHARS = 80;

const closestAttr = (el: HTMLElement, name: string): string | null =>
  typeof el.getAttribute === 'function' ? el.getAttribute(name) : null;

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Title text worth putting in a breadcrumb, or null. */
const titleOf = (text: string | null | undefined): string | null => {
  if (!text) return null;
  const clean = normalize(text).replace(/\(\d+\)\s*$/, '').trim();
  if (!clean || clean.length > MAX_TITLE_CHARS) return null;
  return clean;
};

/**
 * Title text of an element with badge/tab noise removed. Tab links render
 * their count as a nested `.badge` ("Portfolio 9"); tabbed card headers
 * contain the whole tab strip ("Portfolio 9Ideas 84" — JSX drops the
 * whitespace between the tabs). Neither is a usable segment on its own.
 */
const cleanTitleOf = (el: Element | null | undefined): string | null => {
  if (!el || typeof (el as HTMLElement).textContent !== 'string') return null;
  try {
    const heading = el.matches?.('.card-header') ? el.querySelector('h1, h2, h3, h4, h5, h6') : null;
    const source = heading || el;
    const clone = source.cloneNode(true) as HTMLElement;
    clone
      .querySelectorAll('.badge, [role="tablist"], .nav-tabs, .nav, button, select, input, .btn, .btn-group, .dropdown, .form-select, .form-control, .input-group')
      .forEach((n) => n.remove());
    return titleOf(clone.textContent);
  } catch {
    return titleOf((el as HTMLElement).textContent);
  }
};

/** Label of the currently selected tab in the same tab container, if any. */
const selectedTabOf = (scope: Element | null, panel?: Element | null): string | null => {
  if (panel) {
    const labelledBy = panel.getAttribute('aria-labelledby');
    if (labelledBy && panel.ownerDocument) {
      const labelEl = panel.ownerDocument.getElementById(labelledBy);
      const t = cleanTitleOf(labelEl);
      if (t) return t;
    }
    const panelId = panel.getAttribute('id');
    if (panelId && panel.ownerDocument) {
      const ctrl = panel.ownerDocument.querySelector(`[role="tab"][aria-controls="${panelId}"]`);
      const t = cleanTitleOf(ctrl);
      if (t) return t;
    }
    const siblingStrip = panel.closest('.tab-content')?.previousElementSibling;
    if (siblingStrip) {
      const active = siblingStrip.querySelector('[role="tab"][aria-selected="true"], [role="tab"].active, .nav-link.active');
      const t = cleanTitleOf(active);
      if (t) return t;
    }
  }
  if (!scope) return null;
  try {
    const tab =
      scope.querySelector('[role="tab"][aria-selected="true"], [role="tab"].active') ||
      scope.querySelector('.nav-tabs .nav-link.active, .nav-pills .nav-link.active, .nav-link.active');
    return cleanTitleOf(tab);
  } catch {
    return null;
  }
};

/** Automatic segment for an ancestor element: tab label, heading, card header, chart title. */
const autoSegment = (el: HTMLElement, target?: HTMLElement | null): string | null => {
  const tag = el.tagName ? el.tagName.toLowerCase() : '';
  if (tag === 'text') {
    const cls = closestAttr(el, 'class') || '';
    return /\bhighcharts-(title|subtitle)\b/.test(cls) ? titleOf(el.textContent) : null;
  }
  if (closestAttr(el, 'role') === 'tab') {
    return cleanTitleOf(el);
  }
  // Inside a tab panel the tab strip is not an ancestor — use the selected tab.
  try {
    if (el.matches('[role="tabpanel"], .tab-pane')) {
      return selectedTabOf(el.closest('.card, .modal-content, [data-app]'), el);
    }
  } catch {
    // ignore
  }
  let matches = false;
  try {
    matches = el.matches(TITLE_SELECTOR);
  } catch {
    matches = false;
  }
  if (matches) {
    const title = cleanTitleOf(el);
    if (title) return title;
    // Tabbed card headers have no heading text once the tablist is stripped;
    // fall back to the active tab unless the press landed on a tab itself.
    if (el.matches('.card-header') && !target?.closest?.('[role="tab"]')) {
      return selectedTabOf(el);
    }
    return null;
  }
  // Card headers, modal headers and chart titles are siblings of the body we
  // pressed in, not ancestors — resolve them from their container instead.
  try {
    if (el.matches('.card, .card-body')) {
      const header = el.closest('.card')?.querySelector(':scope > .card-header');
      const title = cleanTitleOf(header);
      if (title) return title;
      if (!target?.closest?.('[role="tab"]') && !target?.closest?.('[role="tabpanel"], .tab-pane')) {
        return selectedTabOf(el.closest('.card'));
      }
      return null;
    }
    if (el.matches('.modal-content, .modal-body')) {
      const title = el.closest('.modal-content')?.querySelector(':scope > .modal-header .modal-title');
      return titleOf(title?.textContent);
    }
    if (el.matches('.highcharts-container, .highcharts-root')) {
      const title = el.querySelector('text.highcharts-title, text.highcharts-subtitle');
      return titleOf(title?.textContent);
    }
  } catch {
    // ignore
  }
  return null;
};

export function collectFeatureLocation(target: HTMLElement | null): FeatureLocation {
  const sections: string[] = [];
  let app: string | null = null;
  let el: HTMLElement | null = target;
  while (el && el.nodeType === 1) {
    const segment = autoSegment(el, target);
    if (segment && !sections.includes(segment)) sections.unshift(segment);
    const feature = closestAttr(el, 'data-feature');
    if (feature && !sections.includes(feature)) sections.unshift(feature);
    if (!app) {
      const appAttr = closestAttr(el, 'data-app');
      if (appAttr) app = appAttr;
    }
    el = el.parentElement;
  }
  // When pressing outside the tabbed card/panel (e.g., page header, margins, or
  // empty space around the table), still capture the page's single active tab.
  if (
    target &&
    typeof target.closest === 'function' &&
    !target.closest('[role="tab"], [role="tabpanel"], .tab-pane, .card, .modal-content')
  ) {
    const appRoot =
      target.closest('[data-app]') ||
      target.closest('[data-main-content], main')?.querySelector('[data-app]') ||
      null;
    if (appRoot && closestAttr(appRoot as HTMLElement, 'data-app') !== 'Header') {
      if (!app) {
        app = closestAttr(appRoot as HTMLElement, 'data-app');
      }
      const primaryTabs = appRoot.querySelectorAll(
        '[role="tab"][aria-selected="true"], [role="tab"].active, .nav-tabs .nav-link.active',
      );
      const activeTabs =
        primaryTabs.length > 0
          ? primaryTabs
          : appRoot.querySelectorAll('.nav-pills .nav-link.active, [aria-current="page"]');
      if (activeTabs.length === 1) {
        const tabLabel = cleanTitleOf(activeTabs[0]);
        if (tabLabel && !sections.includes(tabLabel)) {
          sections.push(tabLabel);
        }
      } else if (sections.length === 0 && typeof window !== 'undefined') {
        const pathSeg = window.location.pathname
          .split('/')
          .filter(Boolean)
          .map((s) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
          .join(' / ');
        if (pathSeg) {
          sections.push(pathSeg);
        }
      }
    }
  }
  // A data-feature that is just the short form of a tab label ("Position
  // Sentiment" vs tab "Position Sentiment (Raw Sentiment)") adds nothing,
  // and a combined tab label ("Record Transaction + Journal") is redundant
  // once a more specific child section ("Journal") is present.
  const lower = sections.map((x) => x.toLowerCase());
  const deduped = sections.filter((_, i) => {
    if (lower.some((t, j) => j !== i && t.startsWith(`${lower[i]} (`))) return false;
    const parts = lower[i].split(/\s*\+\s*/);
    if (parts.length > 1 && parts.some((p) => lower.some((t, j) => j !== i && t === p))) {
      return false;
    }
    return true;
  });
  return { app, sections: deduped };
}

/** Builds "App / Page / Section", dropping consecutive duplicates and blanks. */
export function formatBreadcrumb(app: string | null, sections: string[], fallbackApp: string): string {
  const parts = [...(app ? [app] : [fallbackApp]), ...sections]
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .filter((p, i, arr) => p !== arr[i - 1]);
  return parts.join(' / ');
}

/**
 * Menu label when the press landed on a sidebar menu entry
 * (Layout tags each Nav.Link with data-menu-item), or null.
 * A menu entry addresses the app it points to, not the page currently shown.
 */
export function menuItemLabel(target: HTMLElement | null): string | null {
  if (!target || typeof (target as HTMLElement).closest !== 'function') return null;
  try {
    const item = (target as HTMLElement).closest('[data-menu-item]');
    const label = item?.getAttribute('data-menu-item')?.trim();
    return label ? label : null;
  } catch {
    return null;
  }
}

/**
 * Breadcrumb for a press inside the sidebar menu area that is NOT on a menu
 * entry (entries own their exact label via menuItemLabel). Generic across all
 * current and future menu content: the closest data-menu-title/data-feature,
 * else the closest heading-like segment, else just the group name ("Menu"
 * outside any group). Returns null outside [data-menu-area].
 */
export function menuAreaCrumb(target: HTMLElement | null): string | null {
  if (!target || typeof (target as HTMLElement).closest !== 'function') return null;
  let area: Element | null = null;
  try {
    area = (target as HTMLElement).closest('[data-menu-area]');
  } catch {
    return null;
  }
  if (!area) return null;
  if (menuItemLabel(target)) return null;
  let title: string | null = null;
  let scope: HTMLElement | null = target;
  while (scope && scope.nodeType === 1) {
    const named = closestAttr(scope, 'data-menu-title') || closestAttr(scope, 'data-feature');
    if (named && named.trim()) {
      title = named.trim();
      break;
    }
    const seg = autoSegment(scope);
    if (seg) {
      title = seg;
      break;
    }
    if (scope === area) break;
    scope = scope.parentElement;
  }
  let context = 'Menu';
  try {
    const group = (target as HTMLElement).closest('[data-menu-group]');
    if (group && area.contains(group)) {
      context = group.getAttribute('data-menu-group')?.trim() || 'Menu';
    }
  } catch {
    // keep the default context
  }
  if (!title || title === context) return context;
  return context === 'Menu' ? title : `${context} / ${title}`;
}

/**
 * Nearest interactive ancestor that is a genuine control. Walks up manually
 * instead of a single closest() because react-beautiful-dnd marks draggable
 * containers (and their drag handles) role="button" for keyboard dragging —
 * that is accessibility metadata, not a control a hold would operate.
 */
function nearestRealControl(from: HTMLElement): Element | null {
  let scope: Element | null = from;
  while (scope && scope.nodeType === 1) {
    let interactive = false;
    try {
      interactive = scope.matches(
        'input, textarea, select, [contenteditable="true"], button, a, [role="button"], [role="link"]',
      );
    } catch {
      interactive = false;
    }
    if (interactive) {
      const rbd =
        (typeof scope.hasAttribute === 'function' &&
          (scope.hasAttribute('data-rbd-draggable-id') ||
            scope.hasAttribute('data-rbd-drag-handle-draggable-id'))) ||
        false;
      if (!rbd) return scope;
    }
    scope = scope.parentElement;
  }
  return null;
}

/** True when a long-press at this target must NOT summon the suggestion button. */
export function isSuppressedTarget(target: HTMLElement | null): boolean {
  if (!target || typeof (target as HTMLElement).closest !== 'function') return true;
  const el = target as HTMLElement;
  if (el.closest('[data-no-suggest]')) return true;
  // Sidebar menu entries are links under the hood, but a 600ms hold on one
  // is a request about the app it points to — let it through.
  if (menuItemLabel(el)) return false;
  // Tab nav items are buttons/links under the hood, but a 600ms hold is never a
  // click — let it through so tab names become breadcrumb segments.
  if (el.closest('[role="tab"]')) return false;
  if (nearestRealControl(el)) {
    return true;
  }
  try {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return true;
  } catch {
    // Selection API unavailable (tests) — ignore.
  }
  return false;
}
