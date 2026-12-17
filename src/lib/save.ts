// Saving files. Inside a Claude artifact, downloads go through the host's
// `downloads` capability; on a normal website, through a temporary <a download>.

type DownloadsApi = { save(o: { filename: string; data: Blob | Uint8Array | string }): Promise<unknown> };
type ClaudeHost = { use(name: string): Promise<unknown> };

export type SaveResult = 'saved' | 'declined' | 'unavailable';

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
