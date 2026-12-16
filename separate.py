"""Optional local four-stem separation. Requires an existing HTDemucs safetensors cache."""
import json
import sys
import wave
from fractions import Fraction
from pathlib import Path

import numpy as np
import torch
from demucs.htdemucs import HTDemucs
from safetensors import safe_open

source, target = map(Path, sys.argv[1:])
cache = Path.home() / ".cache/huggingface/hub/models--adefossez--HTDemucs/snapshots"
weights = next(cache.glob("*/955717e8.safetensors"), None)
if not weights:
    sys.exit("Install the HTDemucs weights first. See README.")
torch.set_num_threads(4)
with safe_open(str(weights), framework="pt", device="cpu") as f:
    config = json.loads(f.metadata()["kwargs"])
    config["segment"] = Fraction(39, 5)
    net = HTDemucs(**config)
    net.load_state_dict({k: f.get_tensor(k).float() for k in f.keys()})
net.eval()
with wave.open(str(source)) as stream:
    samples = np.frombuffer(stream.readframes(stream.getnframes()), "<i2").reshape(-1, 2) / np.float32(32768)
size, step = 343980, 282240
window = np.minimum(1, np.maximum(.001, np.hanning(size) * 7)).astype("f")
mix = np.zeros((4, len(samples), 2), "f")
norm = np.zeros(len(samples), "f")
with torch.inference_mode():
    for start in range(0, len(samples), step):
        x = torch.from_numpy(samples[start:start+size].T.copy())
        length = x.shape[1]
        mean, std = x.mean(), x.mean(0).std(unbiased=False).clamp(min=1e-6)
        batch = torch.nn.functional.pad((x-mean)/std, (0, size-length))
        parts = net(batch[None])[0, :, :, :length] * std + mean
        parts[2] += x - parts.sum(0)
        mix[:, start:start+length] += parts.numpy().transpose(0, 2, 1) * window[None,:length,None]
        norm[start:start+length] += window[:length]
for name, part in zip(net.sources, mix):
    with wave.open(str(target / (name.capitalize()+".wav")), "wb") as out:
        out.setparams((2, 2, 44100, 0, "NONE", ""))
        out.writeframes((np.clip(part/norm[:,None], -1, 1)*32767).astype("<i2").tobytes())
