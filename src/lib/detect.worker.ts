// Web Worker that runs MediaPipe face landmarks + person segmentation off the main
// thread, so the UI does not freeze. Messages only travel inside this browser tab.
import { createTools, runTools, type Tools, type VisionConfig } from './vision';

type In = { type: 'init'; cfg: VisionConfig } | { type: 'detect'; id: number; image: ImageBitmap };

let tools: Tools | null = null;

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      tools = await createTools(msg.cfg);
      self.postMessage({ type: 'ready', ok: true });
    } catch (err) {
      self.postMessage({ type: 'ready', ok: false, error: String(err) });
    }
    return;
  }
  if (msg.type === 'detect') {
    try {
      if (!tools) throw new Error('not ready');
      const raw = runTools(tools, msg.image);
      msg.image.close();
      const transfer = raw.mask ? [raw.mask.data.buffer] : [];
      (self as unknown as Worker).postMessage({ type: 'result', id: msg.id, raw }, transfer);
    } catch (err) {
      self.postMessage({ type: 'result', id: msg.id, error: String(err) });
    }
  }
};
