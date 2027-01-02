#!/usr/bin/env python3
"""Export the official SLBR watermark-removal checkpoint to ONNX for InpaintX.

SLBR (Visible Watermark Removal via Self-calibrated Localization and Background
Refinement, ACM MM 2021) predicts the watermark mask from the image alone and
restores the background underneath, which suits semi-transparent watermarks.
The official release only ships a PyTorch checkpoint, so this script performs
the one-time conversion into the fixed 256x256 ONNX export the app runs with
onnxruntime-web (`src/config/models.ts` -> `slbr-256`, input kind
`slbr-image`). 256 is the resolution the official test scripts use
(`scripts/test.sh` INPUT_SIZE=256); the network is fully convolutional.

One-time setup
--------------

1. Install the dependencies (CPU torch is enough):

   pip install torch torchvision onnx onnxruntime opencv-python numpy
   # the SLBR repo also imports: tensorboardX progress tqdm scikit-image scikit-learn

2. Clone the official repository next to this project (it provides the network
   definition that matches the checkpoint):

   git clone https://github.com/bcmi/SLBR-Visible-Watermark-Removal

   On current scikit-image the repo's evaluation imports need a small shim in
   the clone (src/models/BasicModel.py and src/models/SLBR.py):

   - from skimage.measure import compare_psnr,compare_ssim
   + from skimage.metrics import peak_signal_noise_ratio as compare_psnr, structural_similarity as compare_ssim

3. Download the pretrained CLWD checkpoint (`model_best.pth.tar`) from the
   links in the SLBR README (Google Drive / OneDrive). Mirrors:

   - https://github.com/KKamaleshKumar/WMR-Model-Weigths/releases/download/BASNet/model_best.pth.tar
   - https://huggingface.co/CuiMuxuan/moonshine-models/resolve/main/slbr.pth.tar

Usage
-----

   python scripts/export_slbr_onnx.py \
     --checkpoint /path/to/model_best.pth.tar \
     --slbr-repo /path/to/SLBR-Visible-Watermark-Removal

The export is written to `public/models/slbr_256.onnx` by default (the folder
is gitignored; see `src/config/models.ts` for how the file is resolved). After
exporting, copy the printed byte size into `expectedBytes` of the `slbr-256`
entry in `src/config/models.ts`, then upload the file to a hosting location of
your choice and add the URL to the entry's `mirrors` for the web deployment.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from types import SimpleNamespace

import torch
import torch.nn as nn

# Checkpoint configuration from the official scripts/test_custom.sh
# (nets=slbr, mask_mode=res, use_refine, k_refine=3, k_skip_stage=3).
CHECKPOINT_ARGS = SimpleNamespace(
    nets="slbr",
    use_refine=True,
    k_refine=3,
    k_skip_stage=3,
    k_center=2,
    mask_mode="res",
    bg_mode="res_mask",
    project_mode="simple",
    sim_metric="cos",
    lr=1e-3,
    name="inpaintx-export",
)

DEFAULT_OUTPUT = Path(__file__).resolve().parent.parent / "public" / "models" / "slbr_256.onnx"


class SlbrExportWrapper(nn.Module):
    """Packages SLBR inference into the tensor contract of the app.

    Mirrors what `src/models/SLBR.py:validate` computes for the final output:
    the refinement-stage image is combined with the final (self-calibrated)
    watermark mask so untouched pixels keep their input values:

        final = pred_ims[0] * mask + image * (1 - mask)
    """

    def __init__(self, net: nn.Module) -> None:
        super().__init__()
        self.net = net

    def forward(self, image: torch.Tensor):
        pred_ims, pred_ms, _ = self.net(image)
        mask = pred_ms[0].clamp(0, 1)
        background = pred_ims[0] * mask + image * (1 - mask)
        return background.clamp(0, 1), mask


def load_network(slbr_repo: Path, args: SimpleNamespace) -> nn.Module:
    sys.path.insert(0, str(slbr_repo))
    try:
        import src.networks as nets  # noqa: E402  (imports the SLBR repo)
    except ImportError as error:  # pragma: no cover - environment specific
        raise SystemExit(
            f"Could not import the SLBR network code from '{slbr_repo}': {error}\n"
            "Pass --slbr-repo with the path to a checkout of "
            "https://github.com/bcmi/SLBR-Visible-Watermark-Removal"
        ) from error

    factory = getattr(nets, args.nets, None) or getattr(nets, "slbr")
    net = factory(args=args)
    net.eval()
    return net


def load_checkpoint(net: nn.Module, checkpoint_path: Path) -> None:
    checkpoint = torch.load(str(checkpoint_path), map_location="cpu", weights_only=False)
    state_dict = checkpoint["state_dict"]
    if isinstance(state_dict, nn.DataParallel):
        state_dict = state_dict.module
    cleaned = {
        (key[len("module.") :] if key.startswith("module.") else key): value
        for key, value in state_dict.items()
    }
    net.load_state_dict(cleaned, strict=True)
    epoch = checkpoint.get("epoch", "?")
    print(f"Loaded checkpoint '{checkpoint_path}' (epoch {epoch})")


def export_onnx(
    net: nn.Module,
    size: int,
    output: Path,
    opset: int,
) -> None:
    wrapper = SlbrExportWrapper(net).eval()
    dummy = torch.rand(1, 3, size, size)

    output.parent.mkdir(parents=True, exist_ok=True)
    export_kwargs = dict(
        input_names=["image"],
        output_names=["output", "mask"],
        opset_version=opset,
        do_constant_folding=True,
    )
    try:
        # torch >= 2.9 defaults to the dynamo exporter; the legacy exporter
        # keeps the graph closest to the reference implementation.
        torch.onnx.export(wrapper, dummy, str(output), dynamo=False, **export_kwargs)
    except TypeError:
        torch.onnx.export(wrapper, dummy, str(output), **export_kwargs)
    print(f"Exported ONNX to '{output}' (input [1,3,{size},{size}], outputs 'output' + 'mask')")


def verify_onnx(path: Path, size: int) -> None:
    import onnxruntime as ort

    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    feed = {session.get_inputs()[0].name: torch.rand(1, 3, size, size).numpy()}
    results = session.run(None, feed)

    expected = {0: (1, 3, size, size), 1: (1, 1, size, size)}
    for index, (value, shape) in enumerate(zip(results, expected.values())):
        actual = tuple(value.shape)  # type: ignore[attr-defined]
        if actual != shape:
            raise SystemExit(f"Output {index} has shape {actual}, expected {shape}")
        minimum = float(value.min())
        maximum = float(value.max())
        print(f"Output '{session.get_outputs()[index].name}': shape={actual} range=[{minimum:.4f}, {maximum:.4f}]")

    size_bytes = path.stat().st_size
    print(f"ONNX file size: {size_bytes} bytes ({size_bytes / 1024 / 1024:.1f} MiB)")
    print(
        "Update `expectedBytes` of the 'slbr-512' entry in src/config/models.ts "
        f"to {size_bytes} so download progress and cache checks stay accurate."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--checkpoint", required=True, help="Path to the SLBR .pth.tar checkpoint")
    parser.add_argument("--slbr-repo", required=True, help="Path to the bcmi/SLBR-Visible-Watermark-Removal checkout")
    parser.add_argument("--size", type=int, default=256, help="Fixed input resolution (default: 256)")
    parser.add_argument("--opset", type=int, default=17, help="ONNX opset version (default: 17)")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help=f"Output path (default: {DEFAULT_OUTPUT})")
    cli = parser.parse_args()

    net = load_network(Path(cli.slbr_repo), CHECKPOINT_ARGS)
    load_checkpoint(net, Path(cli.checkpoint))
    export_onnx(net, cli.size, cli.output, cli.opset)
    verify_onnx(cli.output, cli.size)


if __name__ == "__main__":
    main()
