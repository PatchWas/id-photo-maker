# Posture model

The head model behind **Retouch > Posture** ("Optional, not for official documents"). It is
[LivePortrait](https://github.com/KwaiVGI/LivePortrait) (MIT), not trained by us: `export.py` turns its
published weights into five ONNX files (131 MB together) that run in the browser. Its InsightFace
detector (non-commercial) is not used; the app's own MediaPipe face mesh finds the face.

1. Clone LivePortrait and download `liveportrait/` from https://huggingface.co/KwaiVGI/LivePortrait into
   its `pretrained_weights/` folder.
2. `python3 export.py /path/to/LivePortrait out`. It prints the size and SHA-256 of each file, and how far the
   result is from the original on one of LivePortrait's example photos (0.56 of 255 on average).
3. Zip the files as `posture-model.zip`, upload it to a new GitHub release, and put its address, version and hashes in `POSTURE` in
   `scripts/fetch-models.mjs`.

How the app uses it: `src/lib/headModel.ts` (framing and key points), `src/lib/headTurn.worker.ts` (runs the
files one after the other), `src/lib/autoPosture.ts` (measures the photo and puts the result together).

Good to know:

- The square given to the model must be 2.3 times the height from brows to chin. A tighter one leaves
  seams and changes the teeth and eyes.
- Only the turn (yaw), the sideways tip (roll) and the gaze are changed. The up-down angle (pitch) is
  kept: faces that look straight at the camera measure anywhere from -10 to +11 degrees.
- On one CPU thread (WebAssembly) a photo takes about 45 seconds on our test machine and needs about 700 MB.
