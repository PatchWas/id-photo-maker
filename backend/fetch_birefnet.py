"""Download the optional BiRefNet lite weights (MIT) for the "high quality" toggle.

HivisionIDPhotos' own download script has a name mismatch for this model
("birefnet-lite" vs "birefnet-v1-lite"), so this fetches the same file from the
URL that Hivision's README and script give: BiRefNet's own GitHub release.
"""
import os
import sys

import requests

URL = "https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx"
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hivision", "creator", "weights", "birefnet-v1-lite.onnx")

if os.path.exists(DEST):
    print("exists", DEST)
    sys.exit(0)
os.makedirs(os.path.dirname(DEST), exist_ok=True)
tmp = DEST + ".part"
with requests.get(URL, stream=True, timeout=60) as r:
    r.raise_for_status()
    with open(tmp, "wb") as f:
        for chunk in r.iter_content(1 << 20):
            f.write(chunk)
os.replace(tmp, DEST)
print("saved", DEST)
