"""Make the BiRefNet-lite ONNX model run in a browser on WebGPU. Two rewrites, same maths:

1. Each deformable convolution (exported as GatherND/Mul/Sum over a 64x49x256x256 grid, about
   800 MB per tensor at 1024 px) becomes GridSample + 1x1 Conv, one kernel row at a time. Peak
   memory drops from ~7.4 GB to ~2 GB; before this, laptop GPUs never finished a run.
2. Every Concat with more than 7 inputs becomes a tree of smaller Concats, and every Split with
   more than 7 outputs a tree of smaller Splits, to fit WebGPU's default limit of 8 storage
   buffers per shader.

Usage: python3 prepare_birefnet.py in.onnx out.onnx   (needs: pip install onnx)
Called by scripts/fetch-models.mjs.
"""
import sys
import numpy as np
import onnx
from onnx import helper, numpy_helper, shape_inference, TensorProto

MAX = 7  # inputs (Concat) or outputs (Split); +1 for the other side = 8 buffers


def rewrite_deform(m):
    """torchvision deform_conv2d (stride 1, padding k//2, mask = 2*sigmoid(modulator)), as BiRefNet's
    DeformableConv2d uses it. For kernel row ky, every tap kx samples x bilinearly at
    (y - pad + ky + dy, x - pad + kx + dx) with zeros outside, which is GridSample with
    align_corners=1. The samples are weighted by the mask and summed by a 1x1 Conv over C*K inputs.
    Sampling runs in float32 even in the fp16 model, so the positions stay exact."""
    g = m.graph
    inferred = shape_inference.infer_shapes(m)
    shapes = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim] for v in inferred.graph.value_info}
    inits = {i.name: i for i in g.initializer}
    consts = {n.output[0]: n.attribute[0].t for n in g.node if n.op_type == 'Constant' and n.attribute and n.attribute[0].name == 'value'}
    consumers = {}
    for n in g.node:
        for i in n.input:
            consumers.setdefault(i, []).append(n)
    prefixes = [n.name[: -len('offset_conv/Conv')] for n in g.node if n.name.endswith('atrous_conv/offset_conv/Conv')]
    new_inits, count = [], 0
    nodes = list(g.node)
    for P in prefixes:
        sub = [n for n in nodes if n.name.startswith(P)]
        if not any(n.op_type == 'GatherND' for n in sub):
            continue  # already exported row by row (scripts' own export), nothing to rewrite
        keep = {P + 'offset_conv/Conv', P + 'modulator_conv/Conv'}
        names = {n.name for n in sub}
        byname = {n.name: n for n in sub}
        off_n, mod_n, conv_n = byname[P + 'offset_conv/Conv'], byname[P + 'modulator_conv/Conv'], byname[P + 'Conv']
        outs = [o for n in sub if n.name not in keep for o in n.output if any(c.name not in names for c in consumers.get(o, []))]
        assert len(outs) == 1, (P, outs)
        final_out = outs[0]
        final_n = [n for n in sub if final_out in n.output][0]
        bias = None
        if final_n.op_type == 'Add':
            bias = final_n.input[1]
            assert final_n.input[0] == conv_n.output[0]
            bias_t = consts.get(bias) or inits.get(bias)
        else:
            assert final_n is conv_n
        x, off, mod = off_n.input[0], off_n.output[0], mod_n.output[0]
        W = inits[conv_n.input[1]]
        wa = numpy_helper.to_array(W)
        dt = W.data_type
        Cout, C, K, K2 = wa.shape
        assert K == K2
        _, Cx, H, Wd = shapes[x]
        assert Cx == C, (P, shapes[x])
        pad = K // 2
        nm = lambda s: f'{P}dcn/{s}'
        new = []

        def const(name, arr):
            t = numpy_helper.from_array(arr, nm(name))
            new_inits.append(t)
            return t.name

        def node(op, ins, outs_, **kw):
            new.append(helper.make_node(op, ins, outs_, name=nm(outs_[0].split('/')[-1]), **kw))
            return outs_[0]

        f32 = lambda s: s if dt == TensorProto.FLOAT else node('Cast', [s], [nm(s.split('/')[-1] + '_f32')], to=TensorProto.FLOAT)
        xf = f32(x)
        offf = f32(off)
        # mask = 2 * sigmoid(modulator)
        sig = node('Sigmoid', [mod], [nm('sig')])
        mask = node('Mul', [f32(sig), const('two', np.array(2, np.float32))], [nm('mask')])
        off5 = node('Reshape', [offf, const('off_shape', np.array([1, K, K, 2, H, Wd], np.int64))], [nm('off5')])
        mask4 = node('Reshape', [mask, const('mask_shape', np.array([1, K, K, H, Wd], np.int64))], [nm('mask4')])
        sx, sy = 2.0 / (Wd - 1), 2.0 / (H - 1)
        bx = ((np.arange(Wd)[None, :] - pad + np.arange(K)[:, None]) * sx - 1).astype(np.float32).reshape(1, K, 1, Wd)
        bxn = const('bx', bx)
        acc = None
        for ky in range(K):
            r = f'r{ky}'
            row = node('Gather', [off5, const(f'{r}_i', np.array(ky, np.int64))], [nm(f'{r}_off')], axis=1)  # [1,K,2,H,W]
            dy = node('Gather', [row, const(f'{r}_0', np.array(0, np.int64))], [nm(f'{r}_dy')], axis=2)  # [1,K,H,W]
            dx = node('Gather', [row, const(f'{r}_1', np.array(1, np.int64))], [nm(f'{r}_dx')], axis=2)
            by = ((np.arange(H) - pad + ky) * sy - 1).astype(np.float32).reshape(1, 1, H, 1)
            gx = node('Add', [node('Mul', [dx, const(f'{r}_sx', np.array(sx, np.float32))], [nm(f'{r}_dxs')]), bxn], [nm(f'{r}_gx')])
            gy = node('Add', [node('Mul', [dy, const(f'{r}_sy', np.array(sy, np.float32))], [nm(f'{r}_dys')]), const(f'{r}_by', by)], [nm(f'{r}_gy')])
            ax = const(f'{r}_ax', np.array([4], np.int64))
            grid = node('Concat', [node('Unsqueeze', [gx, ax], [nm(f'{r}_gxu')]), node('Unsqueeze', [gy, ax], [nm(f'{r}_gyu')])], [nm(f'{r}_grid5')], axis=4)
            grid = node('Reshape', [grid, const(f'{r}_gs', np.array([1, K * H, Wd, 2], np.int64))], [nm(f'{r}_grid')])
            samp = node('GridSample', [xf, grid], [nm(f'{r}_samp')], mode='bilinear', padding_mode='zeros', align_corners=1)  # [1,C,K*H,W]
            mrow = node('Gather', [mask4, const(f'{r}_mi', np.array(ky, np.int64))], [nm(f'{r}_m')], axis=1)  # [1,K,H,W]
            mrow = node('Reshape', [mrow, const(f'{r}_ms', np.array([1, 1, K * H, Wd], np.int64))], [nm(f'{r}_m2')])
            v = node('Mul', [samp, mrow], [nm(f'{r}_v')])
            if dt != TensorProto.FLOAT:
                v = node('Cast', [v], [nm(f'{r}_vh')], to=dt)
            v = node('Reshape', [v, const(f'{r}_vs', np.array([1, C * K, H, Wd], np.int64))], [nm(f'{r}_v2')])
            wrow = wa[:, :, ky, :].reshape(Cout, C * K, 1, 1)  # index c*K + kx
            y = node('Conv', [v, const(f'{r}_w', wrow)], [nm(f'{r}_y')], kernel_shape=[1, 1])
            acc = y if acc is None else node('Add', [acc, y], [nm(f'{r}_acc')])
        if bias is not None:
            b = numpy_helper.to_array(bias_t)
            node('Add', [acc, const('bias', b)], [final_out])
        else:
            new[-1].output[0] = final_out  # the last node made acc
        # splice: drop old subgraph nodes (except the offset/modulator convs), put new ones where the old output was made
        idx = nodes.index(final_n)
        nodes = [n for n in nodes[:idx] if n.name not in names or n.name in keep] + new + [n for n in nodes[idx + 1:] if n.name not in names or n.name in keep]
        count += 1
    del g.node[:]
    g.node.extend(nodes)
    g.initializer.extend(new_inits)
    used = {i for n in g.node for i in n.input}
    keep_inits = [i for i in g.initializer if i.name in used]
    del g.initializer[:]
    g.initializer.extend(keep_inits)
    return count


def main(src, dst):
    m = onnx.load(src)
    deforms = rewrite_deform(m)
    g = m.graph
    consts = {n.output[0]: numpy_helper.to_array(n.attribute[0].t) for n in g.node if n.op_type == 'Constant' and n.attribute[0].name == 'value'}
    consts.update({i.name: numpy_helper.to_array(i) for i in g.initializer})
    uid = [0]

    def name(base):
        uid[0] += 1
        return f'{base}__wg{uid[0]}'

    def concat_tree(node):
        axis = helper.get_attribute_value(node.attribute[0])
        ins, out_nodes = list(node.input), []
        while len(ins) > MAX:
            nxt = []
            for k in range(0, len(ins), MAX):
                chunk = ins[k:k + MAX]
                if len(chunk) == 1:
                    nxt.append(chunk[0])
                    continue
                o = name(node.output[0])
                out_nodes.append(helper.make_node('Concat', chunk, [o], name=name(node.name), axis=axis))
                nxt.append(o)
            ins = nxt
        out_nodes.append(helper.make_node('Concat', ins, list(node.output), name=node.name, axis=axis))
        return out_nodes

    def split_tree(node):
        axis = helper.get_attribute_value(node.attribute[0])
        sizes = consts.get(node.input[1]) if len(node.input) > 1 else None
        if sizes is None:
            raise SystemExit(f'{node.name}: split sizes are not constant')
        sizes = [int(s) for s in sizes]
        outs = list(node.output)

        def build(inp, sizes, outs, final_name=None):
            if len(outs) <= MAX:
                c = name(node.name + '_sizes')
                return [helper.make_node('Constant', [], [c], value=numpy_helper.from_array(np.array(sizes, np.int64))),
                        helper.make_node('Split', [inp, c], outs, name=final_name or name(node.name), axis=axis)]
            per = -(-len(outs) // MAX)  # outputs per group, so there are at most MAX groups
            groups = [(sizes[k:k + per], outs[k:k + per]) for k in range(0, len(outs), per)]
            mids = [name(node.name + '_g') if len(o) > 1 else o[0] for _, o in groups]
            nodes = build(inp, [sum(s) for s, _ in groups], mids, final_name)
            for (s, o), mid in zip(groups, mids):
                if len(o) > 1:
                    nodes += build(mid, s, o)
            return nodes

        return build(node.input[0], sizes, outs, node.name)

    new, changed = [], 0
    for n in g.node:
        if n.op_type == 'Concat' and len(n.input) > MAX:
            new += concat_tree(n)
            changed += 1
        elif n.op_type == 'Split' and len(n.output) > MAX:
            new += split_tree(n)
            changed += 1
        else:
            new.append(n)
    # drop Constant nodes nothing uses any more (the old split sizes)
    used = {i for n in new for i in n.input} | {o.name for o in g.output}
    new = [n for n in new if not (n.op_type == 'Constant' and n.output[0] not in used)]
    del g.node[:]
    g.node.extend(new)
    onnx.checker.check_model(m)
    onnx.save(m, dst)
    print(f'prepare_birefnet: rewrote {deforms} deformable convs and {changed} wide nodes')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
