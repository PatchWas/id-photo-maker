import { useEffect, useRef, useState } from 'react';
import { isImageFile } from './imageFile';

/** The file to use from a drop: the first picture, or the first file so the caller can say it isn't one. */
export function pickDropped(files: ArrayLike<File> | undefined): File | undefined {
  const all = Array.from(files ?? []);
  return all.find(isImageFile) ?? all[0];
}

/**
 * Files dropped anywhere on the page go to `onDrop` while `enabled`. The rest of the time a drop does
 * nothing: by default the browser would leave the site to show the file, and the edits would be lost.
 * Returns true while a file is held over the page and can be dropped.
 */
export function useFileDrop(enabled: boolean, onDrop: (file: File) => void): boolean {
  const [over, setOver] = useState(false);
  const live = useRef({ enabled, onDrop });
  live.current = { enabled, onDrop };

  useEffect(() => {
    // A picture of the page itself being dragged: browsers offer it as a file too
    let own = false;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const start = () => (own = true);
    const end = () => (own = false);
    const move = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const ok = live.current.enabled && !own;
      e.dataTransfer!.dropEffect = ok ? 'copy' : 'none';
      setOver(ok);
      // dragover repeats while the file is held: silence means the drag was cancelled, even if no dragleave came
      clearTimeout(leaving);
      leaving = setTimeout(() => setOver(false), 1000);
    };
    const leave = (e: DragEvent) => {
      if (e.relatedTarget) return; // only moved to another element of the page
      // Safari never says where the pointer went: wait for the next dragover before calling it gone
      clearTimeout(leaving);
      leaving = setTimeout(() => setOver(false), 100);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      clearTimeout(leaving);
      setOver(false);
      const file = pickDropped(e.dataTransfer?.files);
      if (file && live.current.enabled && !own) live.current.onDrop(file);
    };
    addEventListener('dragstart', start);
    addEventListener('dragend', end);
    addEventListener('dragenter', move);
    addEventListener('dragover', move);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      clearTimeout(leaving);
      removeEventListener('dragstart', start);
      removeEventListener('dragend', end);
      removeEventListener('dragenter', move);
      removeEventListener('dragover', move);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, []);

  return over && enabled;
}
