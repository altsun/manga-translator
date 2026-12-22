"""Generate deterministic synthetic OCR crops for the development benchmark.

This is a dev-only fixture generator; it is not shipped in the browser app.
The committed PNGs and manifest.json are the reproducible benchmark input.
"""
from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent / "fixtures"
FONTS = {
    "en": [r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\arial.ttf"],
    "vi": [r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\arial.ttf"],
    "ja": [r"C:\Windows\Fonts\msgothic.ttc", r"C:\Windows\Fonts\GOTHICB.TTF"],
}
TEXTS = {
    "en": "The rain stops before dawn.",
    "vi": "Trời tạnh mưa trước bình minh.",
    "ja": "夜明け前に雨が止む",
}


def font(language: str, size: int) -> ImageFont.FreeTypeFont:
    for candidate in FONTS[language]:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    raise SystemExit(f"No fixture font found for {language}; update FONTS.")


def render(language: str, variant: str) -> Image.Image:
    text = TEXTS[language]
    size = 42 if variant != "small" else 30
    face = font(language, size)
    probe = Image.new("RGB", (4, 4), "white")
    measure = ImageDraw.Draw(probe)
    box = measure.textbbox((0, 0), text, font=face)
    width = max(220, box[2] - box[0] + 64)
    height = max(96, box[3] - box[1] + 46)
    if language == "ja" and variant == "vertical":
        # Render Japanese columns vertically (traditional vertical orientation).
        columns = [text[: len(text) // 2], text[len(text) // 2 :]]
        cell = 56
        width = len(columns) * cell + 40
        height = max(len(column) for column in columns) * cell + 52
        image = Image.new("RGB", (width, height), "white")
        draw = ImageDraw.Draw(image)
        for column_index, column in enumerate(reversed(columns)):
            x = 22 + column_index * cell
            for row_index, char in enumerate(column):
                draw.text((x, 20 + row_index * cell), char, font=font(language, 42), fill="black")
        return image
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    if variant == "low-contrast":
        background = Image.new("L", (width, height), 194)
        noise = Image.effect_noise((width, height), 17).convert("L")
        image = Image.merge("RGB", (background.point(lambda v: v - 8), background, background))
        draw = ImageDraw.Draw(image)
        draw.text((32 - box[0], 22 - box[1]), text, font=face, fill=(96, 96, 96))
        return image.filter(ImageFilter.GaussianBlur(0.35))
    draw.text((32 - box[0], 22 - box[1]), text, font=face, fill="black")
    if variant == "vertical":
        image = image.rotate(90, expand=True, fillcolor="white")
    return image


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for language in ("en", "vi", "ja"):
        for variant, orientation, difficulty in (
            ("plain", "horizontal", "plain"),
            ("low-contrast", "horizontal", "low-contrast"),
            ("vertical", "vertical", "orientation"),
            ("small", "horizontal", "small"),
        ):
            image = render(language, variant)
            name = f"{language}-{variant}.png"
            image.save(OUT / name, optimize=True)
            manifest.append({
                "id": f"{language}-{variant}",
                "language": language,
                "orientation": orientation,
                "difficulty": difficulty,
                "text": TEXTS[language],
                "file": name,
            })
    (OUT.parent / "manifest.json").write_text(
        json.dumps({"version": 1, "origin": "synthetic-windows-fonts", "cases": manifest},
                   ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(manifest)} fixture crops to {OUT}")


if __name__ == "__main__":
    main()
