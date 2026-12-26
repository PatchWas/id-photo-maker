// Saving files. Inside a Claude artifact, downloads go through the host's
// `downloads` capability; on a normal website, through the system's save window
// (Chrome and Edge on a computer) or a temporary <a download> (everywhere else).

import { isMobile } from './device';

type DownloadsApi = { save(o: { filename: string; data: Blob | Uint8Array | string }): Promise<unknown> };
type ClaudeHost = { use(name: string): Promise<unknown> };

export type SaveResult = 'saved' | 'declined' | 'unavailable';

/** Folders the save window can open at. A website can't name any other folder, or see the one that was picked. */
export const FOLDERS = ['desktop', 'downloads', 'documents', 'pictures'] as const;
export type Folder = (typeof FOLDERS)[number];

interface SaveHandle {
  name: string;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}
type SavePicker = (o: { suggestedName: string; startIn: Folder; types: { accept: Record<string, string[]> }[] }) => Promise<SaveHandle>;

const savePicker = () => (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

/** The browser can open a save window at a folder. Phones have no Desktop folder, so they keep the plain download. */
export const canChooseFolder = () => !inArtifact() && !isMobile() && typeof savePicker() === 'function';

function host(): ClaudeHost | null {
  return (window as unknown as { claude?: ClaudeHost }).claude ?? null;
}

export const inArtifact = () => !!host();

let downloadsPromise: Promise<DownloadsApi | null> | null = null;
export function downloadsApi(): Promise<DownloadsApi | null> {
  const h = host();
  if (!h) return Promise.resolve(null);
  downloadsPromise ??= h.use('downloads').then((d) => (d as DownloadsApi | null) ?? null).catch(() => null);
  return downloadsPromise;
}

export async function saveFile(filename: string, bytes: Uint8Array, mime: string): Promise<SaveResult> {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  if (inArtifact()) {
    const api = await downloadsApi();
    if (!api) return 'unavailable';
    try {
      await api.save({ filename, data: blob });
      return 'saved';
    } catch {
      return 'declined';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'saved';
}

export interface SavedAs {
  result: SaveResult;
  /** The name the file was given in the save window. Missing when the browser saved it to its download folder instead. */
  name?: string;
}

/**
 * Opens the system's save window at `folder`; the user can still pick any other folder there.
 * Call it straight from a click with the file ready: browsers refuse the window a few seconds after the click.
 */
export async function saveFileAs(filename: string, bytes: Uint8Array, mime: string, folder: Folder): Promise<SavedAs> {
  let handle: SaveHandle;
  try {
    // No `id` option: with one, the browser reopens the last folder used instead of `startIn`.
    handle = await savePicker()!.call(window, {
      suggestedName: filename,
      startIn: folder,
      types: [{ accept: { [mime]: [filename.slice(filename.lastIndexOf('.'))] } }],
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { result: 'declined' };
    // Save windows are blocked here (a browser setting, or the page is inside another site's frame).
    return { result: await saveFile(filename, bytes, mime) };
  }
  const out = await handle.createWritable();
  await out.write(new Blob([bytes as BlobPart], { type: mime }));
  await out.close();
  return { result: 'saved', name: handle.name };
}
