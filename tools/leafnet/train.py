"""Trains LeafNet on the synthetic leaves and writes src/analysis/leafnet/weights.json.

Usage: python tools/leafnet/train.py <val.bin> <train.bin> [<train.bin> ...]
"""
import base64
import json
import sys
from pathlib import Path

import numpy as np
import torch
from torch import nn

CLASSES = ["healthy", "marginal-scorch", "interveinal-chlorosis", "uniform-yellowing", "purpling", "mechanical-damage", "algal-film"]
SIZE = 64
EPOCHS = 14
torch.manual_seed(7)


def load(path: str):
    raw = np.fromfile(path, dtype=np.uint8).reshape(-1, SIZE * SIZE * 3 + 1)
    x = torch.from_numpy(raw[:, :-1].reshape(-1, SIZE, SIZE, 3).copy()).permute(0, 3, 1, 2)
    return x, torch.from_numpy(raw[:, -1].astype(np.int64))


class LeafNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        ch = [3, 12, 24, 32, 48]
        self.convs = nn.ModuleList(nn.Conv2d(ch[i], ch[i + 1], 3, padding=1) for i in range(4))
        self.head = nn.Linear(48, len(CLASSES))

    def forward(self, x):
        for i, conv in enumerate(self.convs):
            x = torch.relu(conv(x))
            if i < 3:
                x = torch.max_pool2d(x, 2)
        return self.head(x.mean((2, 3)))


def norm(x):
    return (x.float() / 255 - 0.5) * 2


val_x, val_y = load(sys.argv[1])
parts = [load(p) for p in sys.argv[2:]]
x, y = torch.cat([p[0] for p in parts]), torch.cat([p[1] for p in parts])
net = LeafNet()
steps = EPOCHS * (len(x) // 96)
opt = torch.optim.AdamW(net.parameters(), lr=4e-3, weight_decay=1e-3)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=6e-3, total_steps=steps, pct_start=0.15)
loss_fn = nn.CrossEntropyLoss(label_smoothing=0.04)


@torch.no_grad()
def evaluate():
    pred = torch.cat([net(norm(b)).argmax(1) for b in val_x.split(512)])
    table = torch.zeros(len(CLASSES), len(CLASSES), dtype=torch.long)
    for t, p in zip(val_y, pred):
        table[t, p] += 1
    return (pred == val_y).float().mean().item(), table


for epoch in range(EPOCHS):
    order = torch.randperm(len(x))
    total = 0.0
    for i in range(len(x) // 96):
        idx = order[i * 96 : (i + 1) * 96]
        batch = x[idx]
        if torch.rand(1) < 0.5:
            batch = batch.flip(3)
        loss = loss_fn(net(norm(batch)), y[idx])
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        total += loss.item()
    print(f"epoch {epoch + 1:2d} loss {total / (len(x) // 96):.3f} val {evaluate()[0]:.4f}", flush=True)

acc, table = evaluate()
print("confusion (rows are the truth)")
for name, row in zip(CLASSES, table.tolist()):
    print(f"{name:24s}", row)

tensors = []
state = {**{f"conv{i}.{k}": getattr(c, k) for i, c in enumerate(net.convs) for k in ("weight", "bias")}, "head.weight": net.head.weight, "head.bias": net.head.bias}
for name, t in state.items():
    a = t.detach().numpy()
    scale = float(np.abs(a).max() / 32767) or 1.0
    q = np.round(a / scale).astype("<i2")
    tensors.append({"name": name, "shape": list(a.shape), "scale": scale, "data": base64.b64encode(q.tobytes()).decode()})
out = Path(__file__).resolve().parents[2] / "src/analysis/leafnet/weights.json"
out.write_text(json.dumps({"classes": CLASSES, "trainedOn": {"images": len(x), "validation": len(val_x), "accuracy": round(acc, 4)}, "tensors": tensors}))

# One reference case so the browser implementation can be checked against PyTorch.
with torch.no_grad():
    ref = net(norm(val_x[:3]))
fixture = Path(__file__).resolve().parents[2] / "tests/fixtures/leafnet-reference.json"
fixture.parent.mkdir(parents=True, exist_ok=True)
fixture.write_text(json.dumps({"inputs": [base64.b64encode(v.permute(1, 2, 0).numpy().tobytes()).decode() for v in val_x[:3]], "logits": ref.tolist()}))
print(f"saved {out} ({out.stat().st_size // 1024} KB), validation accuracy {acc:.4f}")
