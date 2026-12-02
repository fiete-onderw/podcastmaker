# Maakt de PNG's in deze map kleiner (256 kleuren), zonder zichtbaar verschil.
# Uitvoeren vanuit de hoofdmap:  python3 afbeeldingen/verklein.py
# Nodig: Python 3 met Pillow (pip install pillow).
from pathlib import Path
from PIL import Image

map_ = Path(__file__).parent
for bestand in sorted(map_.glob("*.png")):
    voor = bestand.stat().st_size
    beeld = Image.open(bestand).convert("RGBA")
    klein = beeld.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    klein.save(bestand, optimize=True)
    print(f"  {bestand.name}: {voor // 1024} kB -> {bestand.stat().st_size // 1024} kB")
