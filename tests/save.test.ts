import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canChooseFolder, saveFileAs } from '../src/lib/save';

const DESKTOP_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const bytes = new Uint8Array([1, 2, 3]);

function browser(picker: unknown, userAgent = DESKTOP_CHROME) {
  vi.stubGlobal('window', { showSaveFilePicker: picker });
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
}
const failing = (name: string) => vi.fn().mockRejectedValue(Object.assign(new Error(name), { name }));

let link: { click: ReturnType<typeof vi.fn>; remove: () => void; download?: string };
beforeEach(() => {
  vi.useFakeTimers();
  link = { click: vi.fn(), remove: () => {} };
  vi.stubGlobal('document', { createElement: () => link, body: { appendChild: () => {} } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('canChooseFolder', () => {
  it('needs a computer whose browser has a save window', () => {
    browser(vi.fn());
    expect(canChooseFolder()).toBe(true);
    browser(undefined);
    expect(canChooseFolder()).toBe(false);
    browser(vi.fn(), 'Mozilla/5.0 (Linux; Android 16) Chrome/143.0.0.0 Mobile Safari/537.36');
    expect(canChooseFolder()).toBe(false);
  });
});

describe('saveFileAs', () => {
  it('opens at the folder and writes the file under the name picked there', async () => {
    const write = vi.fn();
    const close = vi.fn();
    const picker = vi.fn().mockResolvedValue({ name: 'me.jpg', createWritable: async () => ({ write, close }) });
    browser(picker);
    expect(await saveFileAs('photo.jpg', bytes, 'image/jpeg', 'desktop')).toEqual({ result: 'saved', name: 'me.jpg' });
    expect(picker).toHaveBeenCalledWith({ suggestedName: 'photo.jpg', startIn: 'desktop', types: [{ accept: { 'image/jpeg': ['.jpg'] } }] });
    expect(write.mock.calls[0][0].size).toBe(3);
    expect(close).toHaveBeenCalled();
    expect(link.click).not.toHaveBeenCalled();
  });
  it('saves nothing when the window is closed', async () => {
    browser(failing('AbortError'));
    expect(await saveFileAs('photo.jpg', bytes, 'image/jpeg', 'desktop')).toEqual({ result: 'declined' });
    expect(link.click).not.toHaveBeenCalled();
  });
  it('falls back to a plain download where save windows are blocked', async () => {
    browser(failing('SecurityError'));
    expect(await saveFileAs('photo.jpg', bytes, 'image/jpeg', 'desktop')).toEqual({ result: 'saved' });
    expect(link.click).toHaveBeenCalled();
    expect(link.download).toBe('photo.jpg');
  });
});
