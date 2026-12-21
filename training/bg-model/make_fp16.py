"""Make the half-precision copy of an exported model, for GPUs with shader-f16.

The deformable-conv sampling (GridSample and the grid maths around it) stays in float32 so the
sample positions stay exact; everything else becomes float16. Input and output stay float32.
Usage: python make_fp16.py model_fp32.onnx model_fp16.onnx   (pip install onnx onnxconverter-common)
"""
import sys
import onnx
from onnxconverter_common import float16

m = onnx.load(sys.argv[1])
keep32 = [n.name for n in m.graph.node if '/atrous_conv/' in n.name and n.op_type != 'Conv' and '/offset_conv/' not in n.name and '/modulator_conv/' not in n.name]
m16 = float16.convert_float_to_float16(m, keep_io_types=True, node_block_list=keep32, disable_shape_infer=False)
# The converter leaves Cast(to=float) nodes as they are while it marks their outputs float16
# (Swin's attention-mask maths): point them at float16 too, except in the float32 sampling part.
types = {v.name: v.type.tensor_type.elem_type for v in list(m16.graph.value_info) + list(m16.graph.output)}
fixed = 0
for n in m16.graph.node:
    if n.op_type == 'Cast' and n.name not in keep32 and types.get(n.output[0]) == onnx.TensorProto.FLOAT16:
        for a in n.attribute:
            if a.name == 'to' and a.i == onnx.TensorProto.FLOAT:
                a.i = onnx.TensorProto.FLOAT16
                fixed += 1
print(f'fp16: retargeted {fixed} Cast nodes')
onnx.save(m16, sys.argv[2])
print(f'fp16: kept {len(keep32)} sampling nodes in float32')
