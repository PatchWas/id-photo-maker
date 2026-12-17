import { describe, expect, it } from 'vitest';
import { assessFace, poseFromMatrix } from '../src/lib/faceQuality';
import { FACE_CHECKS } from '../src/config/faceChecks';

const rad = (d: number) => (d * Math.PI) / 180;
/** R = Rz(roll) · Ry(yaw) · Rx(pitch), returned as a column-major 4×4 like MediaPipe's. */
function matrix(yaw: number, pitch: number, roll: number, scale = 1) {
  const [a, b, c] = [rad(roll), rad(yaw), rad(pitch)];
  const Rz = [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  const Ry = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]];
  const Rx = [[1, 0, 0], [0, Math.cos(c), -Math.sin(c)], [0, Math.sin(c), Math.cos(c)]];
  const mul = (A: number[][], B: number[][]) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
  const R = mul(mul(Rz, Ry), Rx);
  const out = new Array(16).fill(0);
  for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) out[col * 4 + r] = R[r][col] * scale;
  out[15] = 1;
  return out;
}

describe('poseFromMatrix', () => {
  it('recovers yaw, pitch and roll', () => {
    const p = poseFromMatrix(matrix(12, -7, 4));
    expect(p.yaw).toBeCloseTo(12, 5);
    expect(p.pitch).toBeCloseTo(-7, 5);
    expect(p.roll).toBeCloseTo(4, 5);
  });
  it('ignores uniform scale', () => {
    const p = poseFromMatrix(matrix(5, 3, -2, 7.5));
    expect(p.yaw).toBeCloseTo(5, 5);
    expect(p.pitch).toBeCloseTo(3, 5);
    expect(p.roll).toBeCloseTo(-2, 5);
  });
});

describe('assessFace', () => {
  it('passes a frontal neutral face', () => {
    expect(assessFace({ yaw: 2, pitch: -3, roll: 1 }, { eyeBlinkLeft: 0.1, jawOpen: 0.02 }).issues).toEqual([]);
  });
  it('flags a turned head and a raised chin using the config limits', () => {
    const q = assessFace({ yaw: FACE_CHECKS.maxYawDeg + 1, pitch: FACE_CHECKS.pitchOffsetDeg + FACE_CHECKS.maxPitchDeg + 1, roll: 0 }, null);
    expect(q.issues).toEqual(['turned', 'tilted']);
  });
  it('flags closed eyes, open mouth and a big smile', () => {
    const q = assessFace(null, { eyeBlinkRight: 0.9, jawOpen: 0.5, mouthSmileLeft: 0.8, mouthSmileRight: 0.8 });
    expect(q.issues).toEqual(['eyesClosed', 'mouthOpen', 'notNeutral']);
  });
});
