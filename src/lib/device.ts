// What this device can handle.

/** Phones and tablets. */
export function isMobile(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const ua = nav.userAgent;
  // iPadOS reports itself as a Mac; touch points tell them apart.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  return ios || nav.userAgentData?.mobile === true || /Android|Mobi/i.test(ua);
}

/**
 * True on phones, tablets and computers with under 8 GB of memory. iOS closes the whole tab
 * ("A problem repeatedly occurred", or the site starting again from the home screen) when a
 * page uses more than about 1.5 GB, and the larger on-device models can go past that.
 */
export function tooLittleMemory(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return isMobile() || (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 8);
}

/** A computer or phone with few processor cores or little memory. Heavy visual effects and early model setup are left out there. */
export function weakDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return nav.hardwareConcurrency <= 4 || (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4);
}

interface Connection {
  saveData?: boolean;
  effectiveType?: string;
  /** Mbit/s, measured by the browser on recent downloads (it reports at most 10) */
  downlink?: number;
}
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

/** The browser's data saver is on. */
export const savesData = () => connection()?.saveData === true;

/** Under about 5 Mbit/s, where the on-device tools take a while to download. False in browsers that don't tell (Safari, Firefox). */
export function slowConnection(c: Connection | undefined = connection()): boolean {
  if (!c) return false;
  return (c.effectiveType !== undefined && c.effectiveType !== '4g') || (typeof c.downlink === 'number' && c.downlink < 5);
}
