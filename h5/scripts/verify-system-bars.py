"""Check real Android screenshots for light system-bar/safe-area regressions."""
import json
import sys
from pathlib import Path

from PIL import Image

background = (12, 10, 11)
results = []
for filename in sys.argv[1:]:
    with Image.open(filename) as image:
        image = image.convert("RGB")
        # Left edge avoids the clock, status icons and navigation controls.
        samples = {
            "status_bar": image.getpixel((10, 10)),
            "navigation_bar": image.getpixel((10, image.height - 10)),
        }
        for region, pixel in samples.items():
            assert all(abs(a - b) <= 8 for a, b in zip(pixel, background)), (
                f"{filename}: {region} is {pixel}, expected {background}"
            )
        results.append({"screenshot": Path(filename).name, **samples})
Path("artifacts/android-system-bars.json").write_text(json.dumps(results, indent=2))
print(json.dumps(results))
