import { describe, expect, it } from 'vitest';
import { isRear, otherCamera } from '../src/lib/camera';

describe('otherCamera', () => {
  it('asks a phone for the opposite side', () => {
    expect(otherCamera({ facing: 'user', deviceId: 'a' }, ['a', 'b', 'c'])).toEqual({ facingMode: { exact: 'environment' } });
    expect(otherCamera({ facing: 'environment', deviceId: 'b' }, ['a', 'b', 'c'])).toEqual({ facingMode: { exact: 'user' } });
  });
  it('steps through webcams that have no side', () => {
    expect(otherCamera({ deviceId: 'a' }, ['a', 'b'])).toEqual({ deviceId: { exact: 'b' } });
    expect(otherCamera({ deviceId: 'b' }, ['a', 'b'])).toEqual({ deviceId: { exact: 'a' } });
  });
});

describe('isRear', () => {
  it('uses the reported side first, then the camera name', () => {
    expect(isRear({ facing: 'environment' })).toBe(true);
    expect(isRear({ facing: 'user', label: 'back' })).toBe(false);
    expect(isRear({ label: 'camera2 0, facing back' })).toBe(true);
    expect(isRear({ label: 'Integrated Webcam' })).toBe(false);
  });
});
