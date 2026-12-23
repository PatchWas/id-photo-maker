// Opening the live camera and choosing which one to switch to.

const SIZE = { width: { ideal: 1920 }, height: { ideal: 1440 } };

type Info = { facing?: string; deviceId?: string; label?: string };

export const trackInfo = (track: MediaStreamTrack): Info => {
  const s = track.getSettings();
  return { facing: s.facingMode, deviceId: s.deviceId, label: track.label };
};

/** True for a rear camera. Some browsers leave facingMode empty, so the camera's name is the backup. */
export const isRear = ({ facing, label }: Info) => (facing ? facing === 'environment' : /\b(back|rear|environment)\b/i.test(label ?? ''));

/**
 * What to ask for when switching away from `current`.
 * Phones: the opposite side, so the system picks its main lens there (not every wide or zoom lens in turn).
 * Computers: webcams have no side, so take the next one in the list.
 */
export function otherCamera(current: Info, cameraIds: string[]): MediaTrackConstraints {
  if (current.facing === 'user' || current.facing === 'environment') {
    return { facingMode: { exact: current.facing === 'user' ? 'environment' : 'user' } };
  }
  const next = cameraIds[(cameraIds.indexOf(current.deviceId ?? '') + 1) % cameraIds.length];
  return { deviceId: { exact: next } };
}

export const openCamera = (which: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video: { ...which, ...SIZE }, audio: false });

export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((tr) => tr.stop());

/** Ids of the connected cameras. Only complete once the user has allowed camera access. */
export async function cameraIds(): Promise<string[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId);
}
