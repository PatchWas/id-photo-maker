import json, os
here = os.path.dirname(os.path.abspath(__file__))
def code(src): return {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': src}
def md(src): return {'cell_type': 'markdown', 'metadata': {}, 'source': src}
cells = [md('# Fine-tune BiRefNet-lite on P3M-10k for ID photos\n\nSettings: GPU (T4 or P100), Internet on. Then Save Version > Save & Run All. '
            'Results land in Output: `birefnet_ft.onnx`, `results.json`, `results.jpg`, `train_log.txt`, `best.pt`, `train_state.pt`.\n\n'
            'Data: P3M-10k (MIT), Li et al., "Privacy-Preserving Portrait Matting", ACM MM 2021. Model: BiRefNet-lite (MIT), Zheng et al. 2024.'),
         code('!pip install -q kornia einops\nimport torch; print(torch.__version__, torch.cuda.get_device_name(0) if torch.cuda.is_available() else "NO GPU: turn on a GPU accelerator")')]
for f in ('evalset.py', 'export_onnx.py', 'train_bg.py'):
    cells.append(code(f'%%writefile {f}\n' + open(os.path.join(here, f)).read()))
cells.append(code('# Training time in hours (the whole run must stay under Kaggle\'s 12 h limit).\n'
                  '# To continue an earlier run: add its Output as an input dataset and set RESUME to its train_state.pt path.\n'
                  '!HOURS=8 RESUME= python train_bg.py'))
cells.append(code('!ls -la /kaggle/working && cat /kaggle/working/results.json | head -40'))
nb = {'cells': cells, 'metadata': {'kernelspec': {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'}, 'language_info': {'name': 'python'}}, 'nbformat': 4, 'nbformat_minor': 5}
json.dump(nb, open(os.path.join(here, 'bg-model-finetune.ipynb'), 'w'), indent=1)
print('wrote bg-model-finetune.ipynb')
