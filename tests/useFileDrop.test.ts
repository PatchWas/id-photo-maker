import { describe, expect, it } from 'vitest';
import { pickDropped } from '../src/lib/useFileDrop';

const file = (name: string, type = '') => new File(['x'], name, { type });

describe('pickDropped', () => {
  it('takes the first picture out of several files', () => {
    const photo = file('me.jpg', 'image/jpeg');
    expect(pickDropped([file('notes.pdf', 'application/pdf'), photo, file('two.png', 'image/png')])).toBe(photo);
  });
  it('knows a picture by its name when the type is missing', () => {
    const heic = file('IMG_1.HEIC');
    expect(pickDropped([file('a.txt'), heic])).toBe(heic);
  });
  it('gives back a file that is no picture, so the app can say so', () => {
    const pdf = file('notes.pdf', 'application/pdf');
    expect(pickDropped([pdf])).toBe(pdf);
    expect(pickDropped([])).toBeUndefined();
    expect(pickDropped(undefined)).toBeUndefined();
  });
});
