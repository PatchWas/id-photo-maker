"""Make the BiRefNet-lite ONNX model run on WebGPU devices with the default limit of
8 storage buffers per shader: every Concat with more than 7 inputs becomes a tree of
smaller Concats, and every Split with more than 7 outputs becomes a tree of smaller
Splits. The maths is unchanged (same values, same order).

Usage: python3 prepare_birefnet.py in.onnx out.onnx   (needs: pip install onnx)
Called by scripts/fetch-models.mjs.
"""
import sys
import numpy as np
import onnx
from onnx import helper, numpy_helper

MAX = 7  # inputs (Concat) or outputs (Split); +1 for the other side = 8 buffers


def main(src, dst):
    m = onnx.load(src)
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
    print(f'prepare_birefnet: rewrote {changed} nodes')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
