import { describe, expect, it } from 'vitest';
import { slowConnection } from '../src/lib/device';

describe('slowConnection', () => {
  it('is false when the browser does not tell', () => {
    expect(slowConnection(undefined)).toBe(false);
    expect(slowConnection({})).toBe(false);
  });
  it('is true on 3G or slower, or under 5 Mbit/s', () => {
    expect(slowConnection({ effectiveType: '3g', downlink: 10 })).toBe(true);
    expect(slowConnection({ effectiveType: '4g', downlink: 1.6 })).toBe(true);
  });
  it('is false on a fast connection', () => {
    expect(slowConnection({ effectiveType: '4g', downlink: 10 })).toBe(false);
  });
});
