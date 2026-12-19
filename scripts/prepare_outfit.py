"""Make the AI outfit model give correct results on ONNX Runtime Web's WebGPU backend.

ONNX Runtime Web 1.31's WebGPU Conv gives wrong results when the number of input channels
is not a multiple of 4 (for example 51 or 99: the outfit choice adds 3 channels at every
level of the U-Net). On a GPU the outfit then came out as smeared patches; on the CPU it was
fine. This pads the input of each such Conv with zero channels and gives the weights matching
zero columns, so the result is exactly the same and every backend computes it correctly.

Usage: python3 prepare_outfit.py in.onnx out.onnx   (needs `pip install onnx`)
"""
import sys

import numpy as np
import onnx
from onnx import helper, numpy_helper


def main(src, dst):
    m = onnx.load(src)
    g = m.graph
    inits = {t.name: t for t in g.initializer}
    nodes, fixed = [], 0
    for n in g.node:
        if n.op_type == "Conv" and n.input[1] in inits:
            w = numpy_helper.to_array(inits[n.input[1]])
            cin = w.shape[1]
            group = next((a.i for a in n.attribute if a.name == "group"), 1)
            extra = (-cin) % 4
            if extra and group == 1:
                p = f"{n.name}_c4"
                wpad = np.concatenate([w, np.zeros((w.shape[0], extra) + w.shape[2:], w.dtype)], 1)
                inits[n.input[1]].CopyFrom(numpy_helper.from_array(wpad, n.input[1]))
                pads = np.zeros(2 * w.ndim, np.int64)
                pads[w.ndim + 1] = extra  # end of the channel axis
                g.initializer.append(numpy_helper.from_array(pads, f"{p}_pads"))
                nodes.append(helper.make_node("Pad", [n.input[0], f"{p}_pads"], [f"{p}_x"], name=f"{p}_pad", mode="constant"))
                n.input[0] = f"{p}_x"
                fixed += 1
        nodes.append(n)
    del g.node[:]
    g.node.extend(nodes)
    onnx.checker.check_model(m)
    onnx.save(m, dst)
    print(f"prepare_outfit: padded {fixed} Conv inputs to a multiple of 4 channels")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
