/**
 * True when the app was opened from a home screen icon (installed PWA) rather
 * than a browser tab. Browser only: iOS Safari reports it on navigator.standalone,
 * everything else through the display-mode media query.
 */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
