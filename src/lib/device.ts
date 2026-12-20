// What this device can handle.

/**
 * True on phones, tablets and computers with under 8 GB of memory. iOS closes the whole tab
 * ("A problem repeatedly occurred", or the site starting again from the home screen) when a
 * page uses more than about 1.5 GB, and the larger on-device models can go past that.
 */
export function tooLittleMemory(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const ua = nav.userAgent;
  // iPadOS reports itself as a Mac; touch points tell them apart.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const mobile = ios || nav.userAgentData?.mobile === true || /Android|Mobi/i.test(ua);
  return mobile || (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 8);
}
