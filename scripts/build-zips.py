#!/usr/bin/env python3
"""Build reproducible release ZIPs into dist/."""
import hashlib
import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
FIXED_DT = (2026, 12, 15, 12, 0, 0)


def build_zip(out_path: Path, entries: list[tuple[Path, str]]) -> str:
    tmp = out_path.with_suffix(".zip.tmp")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for src, arcname in entries:
            zi = zipfile.ZipInfo(arcname, date_time=FIXED_DT)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, src.read_bytes())
    os.replace(tmp, out_path)
    return hashlib.sha256(out_path.read_bytes()).hexdigest()[:16]


def main() -> None:
    DIST.mkdir(parents=True, exist_ok=True)
    archives = [
        (
            DIST / "exactplaces-woocommerce-checkout.zip",
            [
                (ROOT / "woocommerce" / "tachyon-checkout.php", "exactplaces-woocommerce-checkout/tachyon-checkout.php"),
                (ROOT / "woocommerce" / "uninstall.php", "exactplaces-woocommerce-checkout/uninstall.php"),
                (ROOT / "woocommerce" / "readme.txt", "exactplaces-woocommerce-checkout/readme.txt"),
                (ROOT / "LICENSE", "exactplaces-woocommerce-checkout/LICENSE"),
            ],
        ),
        (
            DIST / "exactplaces-shopify-checkout-extension.zip",
            [
                (ROOT / "shopify" / "shopify.extension.toml", "exactplaces-shopify-checkout-extension/shopify.extension.toml"),
                (ROOT / "shopify" / "package.json", "exactplaces-shopify-checkout-extension/package.json"),
                (ROOT / "shopify" / "src" / "address-helpers.mjs", "exactplaces-shopify-checkout-extension/src/address-helpers.mjs"),
                (ROOT / "shopify" / "src" / "Checkout.jsx", "exactplaces-shopify-checkout-extension/src/Checkout.jsx"),
                (ROOT / "LICENSE", "exactplaces-shopify-checkout-extension/LICENSE"),
            ],
        ),
        (
            DIST / "exactplaces-sdk.zip",
            [
                (ROOT / "sdk" / "tachyon-sdk.mjs", "exactplaces-sdk/exactplaces-sdk.mjs"),
                (ROOT / "sdk" / "tachyon-sdk.d.ts", "exactplaces-sdk/exactplaces-sdk.d.ts"),
                (ROOT / "sdk" / "package.json", "exactplaces-sdk/package.json"),
                (ROOT / "LICENSE", "exactplaces-sdk/LICENSE"),
            ],
        ),
    ]
    for out_path, entries in archives:
        sha = build_zip(out_path, entries)
        print(f"{out_path.name} ({out_path.stat().st_size} B, sha256={sha})")


if __name__ == "__main__":
    main()
