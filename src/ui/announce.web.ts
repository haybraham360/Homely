let region: HTMLElement | undefined;

/** The phone's announcement does nothing in a browser: a hidden live region is read out instead. */
export function announce(message: string) {
  if (!region) {
    region = document.createElement('div');
    region.setAttribute('aria-live', 'polite');
    region.style.cssText =
      'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    document.body.append(region);
  }
  // Emptied first, so the same words are read again.
  const spot = region;
  spot.textContent = '';
  setTimeout(() => (spot.textContent = message), 100);
}
