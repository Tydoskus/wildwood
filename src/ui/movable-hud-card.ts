type Position = { x: number; y: number };
type CardStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * A HUD card the player can move: the stat tracker, the quest tracker and Auto
 * Farm share it. Drag the handle (a tap toggles), arrow keys move it, Home or a
 * double tap puts it back; touches on it never reach the world, and a world
 * gesture that slides across it keeps going.
 */
export function installMovableHudCard(options: {
  panel: HTMLElement;
  handle: HTMLButtonElement;
  storage: () => CardStorage | undefined;
  positionKey: string;
  /** Cards with the same layout in both HUDs keep their original saved position. */
  sharedPosition?: boolean;
  /** Only trackers docked under the profile reserve space above the stat gains. */
  profileHeight?: '--quest-height' | '--breakdown-height';
  toggle: () => void;
  /** Fold other trackers in Compact. Restore each Classic preference when leaving. */
  fold?: (compact: boolean) => void;
  /** Whether it can move now (Auto Farm opened is a fixed window); always, by default. */
  movable?: () => boolean;
  /** Opt in to persistent double-click/tap locking instead of position reset. */
  lockKey?: string;
}) {
  const movable = () => options.movable?.() ?? true;
  const { panel, handle } = options;
  const gainLog = options.profileHeight && panel.ownerDocument.getElementById('pickupLog');
  const cleanup: (() => void)[] = [];
  function listen(target: EventTarget, type: string, listener: EventListener, capture = false) {
    target.addEventListener(type, listener, capture);
    cleanup.push(() => target.removeEventListener(type, listener, capture));
  }
  let position: Position | null = null;
  let drag: { id: number; offset: Position; start: Position; moved: boolean } | null = null;
  let suppressClick = false;
  let locked = false;
  let pendingTap: ReturnType<typeof setTimeout> | undefined;
  try { locked = Boolean(options.lockKey && options.storage()?.getItem(options.lockKey) === 'true'); } catch {}
  function paintLock() {
    if (!options.lockKey) return;
    panel.classList.toggle('is-position-locked', locked);
    handle.title = locked ? 'Position locked. Double-click or double-tap to unlock.'
      : 'Drag or use arrow keys to move. Double-click or double-tap to lock.';
    handle.setAttribute('aria-description', handle.title);
  }
  paintLock();
  const compact = () => panel.ownerDocument.documentElement.classList.contains('compact-hud');
  const positionKey = () => !options.sharedPosition && compact()
    ? options.positionKey + (window.innerWidth > window.innerHeight ? '.landscape' : '.portrait')
    : options.positionKey;
  let activeKey = positionKey();
  function loadPosition() {
    activeKey = positionKey();
    position = null;
    try {
      const saved = JSON.parse(options.storage()?.getItem(activeKey) ?? 'null');
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) position = { x: saved.x, y: saved.y };
    } catch { /* Use the default position. */ }
  }
  loadPosition();
  const save = () => {
    try { options.storage()?.setItem(activeKey, JSON.stringify(position)); } catch { /* Keep it for this session. */ }
  };
  /** Where a card at `desired` fits: on screen and clear of the toolbar, whatever the window is now. */
  function clamp(desired: Position): Position {
    const doc = panel.ownerDocument;
    const inCompact = compact();
    const nav = doc.getElementById(inCompact ? 'compactMenuButton' : 'toolbar')?.getBoundingClientRect();
    const profile = inCompact ? doc.querySelector('.player-hud-stack')?.getBoundingClientRect() : undefined;
    const left = Math.max(8, profile?.left ?? 0);
    const top = Math.max(8, profile?.top ?? 0);
    const right = inCompact && nav?.right ? nav.right : window.innerWidth - 8;
    const floor = nav && nav.top > panel.offsetHeight + top + 8 ? Math.min(window.innerHeight, nav.top) : window.innerHeight;
    return {
      x: Math.max(left, Math.min(desired.x, right - panel.offsetWidth)),
      y: Math.max(top, Math.min(desired.y, floor - panel.offsetHeight - 8)),
    };
  }
  /**
   * Draws the card where the player put it, pulled on screen if the window is
   * smaller. The pull is only drawn, never kept: Firefox on Android reports a
   * tiny window for a moment when it comes back from the background, and
   * keeping the pull sent the card to the top for good.
   */
  function place() {
    if (activeKey !== positionKey()) loadPosition();
    if (gainLog && options.profileHeight) {
      const height = position || panel.hidden ? 0 : panel.offsetHeight;
      const space = !height ? '0px' : panel.classList.contains('is-collapsed') ? `${height + 6}px`
        : `calc(${height + 6}px + var(--tracker-open-gap, 0px))`;
      if (gainLog.style.getPropertyValue(options.profileHeight) !== space) gainLog.style.setProperty(options.profileHeight, space);
    }
    if (!movable() || panel.hidden || panel.offsetWidth === 0 || panel.offsetHeight === 0) return;
    // A window this small is one still being restored; the next resize is the real one.
    if (window.innerWidth < 120 || window.innerHeight < 120) return;
    if (!position) for (const property of ['left', 'top', 'right', 'bottom', 'transform']) panel.style.removeProperty(property);
    if (!position && !options.sharedPosition && compact()) return; // CSS follows cutouts and neighbouring trackers.
    const bounds = panel.getBoundingClientRect();
    const desired = position ?? { x: bounds.left, y: bounds.top };
    const { x, y } = clamp(desired);
    if (!position && x === desired.x && y === desired.y) return;
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    // A card centred by its stylesheet (Auto Farm) is placed by its corner once moved.
    panel.style.transform = 'none';
  }
  function home() {
    position = null;
    for (const property of ['left', 'top', 'right', 'bottom', 'transform']) panel.style.removeProperty(property);
    save(); place();
  }
  listen(handle, 'pointerdown', raw => {
    const event = raw as PointerEvent;
    if (event.button !== 0 || !movable() || locked) return;
    const bounds = panel.getBoundingClientRect();
    suppressClick = false;
    drag = { id: event.pointerId, offset: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
      start: { x: event.clientX, y: event.clientY }, moved: false };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  listen(handle, 'pointermove', raw => {
    const event = raw as PointerEvent;
    if (!drag || drag.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) > 6) drag.moved = true;
    if (!drag.moved) return;
    position = clamp({ x: event.clientX - drag.offset.x, y: event.clientY - drag.offset.y });
    panel.classList.add('is-dragging');
    place();
  });
  const finishDrag = () => {
    if (drag?.moved) { suppressClick = true; save(); }
    drag = null;
    panel.classList.remove('is-dragging');
  };
  for (const type of ['pointerup', 'lostpointercapture']) listen(handle, type, finishDrag);
  // A cancelled press (the browser took the gesture) never also toggles the card.
  listen(handle, 'pointercancel', () => { finishDrag(); suppressClick = true; });
  function toggleLock() {
    locked = !locked;
    if (locked) {
      finishDrag();
      const bounds = panel.getBoundingClientRect();
      position = { x: bounds.left, y: bounds.top };
      save();
    }
    try { options.storage()?.setItem(options.lockKey!, String(locked)); } catch {}
    paintLock();
    place();
  }
  function toggle() {
    if (options.fold && compact() && panel.classList.contains('is-collapsed')) {
      window.dispatchEvent(new window.CustomEvent('wildstat:tracker-open', { detail: panel }));
    }
    options.toggle();
  }
  if (options.fold) listen(window, 'wildstat:tracker-open', event => {
    if ((event as CustomEvent).detail !== panel && !panel.classList.contains('is-collapsed')) options.fold?.(true);
  });
  listen(window, 'wildstat:hud-layout', () => {
    if (pendingTap !== undefined) { clearTimeout(pendingTap); pendingTap = undefined; }
    loadPosition();
    options.fold?.(compact());
    place();
  });
  listen(window, 'wildstat:hud-reset', home);
  listen(handle, 'dblclick', () => { if (!options.lockKey && movable()) home(); });
  listen(handle, 'click', raw => {
    if (suppressClick && (raw as MouseEvent).detail !== 0) { suppressClick = false; return; }
    if (options.lockKey && (raw as MouseEvent).detail !== 0) {
      if (pendingTap !== undefined) {
        clearTimeout(pendingTap); pendingTap = undefined;
        toggleLock();
      } else pendingTap = setTimeout(() => { pendingTap = undefined; toggle(); }, 350);
      return;
    }
    toggle();
  });
  listen(handle, 'keydown', raw => {
    const event = raw as KeyboardEvent;
    if (options.lockKey && event.key === 'Home') { event.preventDefault(); return; }
    if (locked) {
      if (event.key.startsWith('Arrow')) event.preventDefault();
      return;
    }
    if (!movable()) return;
    if (event.key === 'Home') { event.preventDefault(); home(); return; }
    const delta = ({ ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] } as Record<string, number[]>)[event.key];
    if (!delta) return;
    event.preventDefault();
    const bounds = panel.getBoundingClientRect();
    position = clamp({ x: bounds.left + delta[0], y: bounds.top + delta[1] });
    place(); save();
  });
  // A gesture starting in the world stays there when it crosses the card.
  listen(window, 'pointerdown', raw => {
    const event = raw as PointerEvent;
    if (event.button === 0 && (event.target as HTMLElement | null)?.tagName === 'CANVAS') panel.classList.add('is-world-gesture');
  }, true);
  const endWorldGesture = () => panel.classList.remove('is-world-gesture');
  for (const type of ['pointerup', 'pointercancel']) listen(window, type, endWorldGesture, true);
  listen(window, 'blur', () => { endWorldGesture(); finishDrag(); });
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick', 'wheel']) {
    listen(panel, type, event => event.stopPropagation());
  }
  // A click or drag on the card hands the keyboard back to the world once it ends: focus left on a
  // button or slider here kept the arrow keys, and players could not walk until they clicked elsewhere.
  // Typing in a text field keeps its focus; reaching the card with Tab never moves it.
  listen(panel, 'pointerup', () => globalThis.setTimeout(() => {
    const focused = panel.ownerDocument.activeElement as HTMLElement | null;
    if (!focused || !panel.contains(focused) || focused.tagName === 'TEXTAREA' || (focused.tagName === 'INPUT' && (focused as HTMLInputElement).type !== 'range')) return;
    focused.blur();
  }, 0));
  for (const type of ['keydown', 'keyup']) listen(panel, type, raw => {
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes((raw as KeyboardEvent).code)) raw.stopPropagation();
  });
  listen(window, 'resize', place);
  // Expanding settings, help, or More can change the card's height.
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
  observer?.observe(panel);
  return { place, destroy() {
    if (pendingTap !== undefined) clearTimeout(pendingTap);
    observer?.disconnect();
    if (gainLog && options.profileHeight) gainLog.style.removeProperty(options.profileHeight);
    for (const dispose of cleanup) dispose();
  } };
}
