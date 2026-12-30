"""Build QDC's 4x4 in-game portrait sheet locally from the Librarium Ultrapack.

Requires Pillow. Run: python3 tools/companion_portraits.py 'Aekashics Librarium Static Battlers.zip'
"""
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

from PIL import Image, ImageFilter, ImageOps


# Companion ID order. Crop coordinates in pixels of the alpha-trimmed front view:
# center x, center y, square side, aura, optional shadow/midtone/highlight ramp.
ICE = ('#10112c', '#3482ce', '#efffff')
FIRE = ('#350e24', '#fc4c13', '#fff88e')
PORTRAITS = [
    ('Mountain Wolf', 48, 89, 128, '#59bbff', ('#141732', '#7da1cd', '#fff6dc')),
    ('Wind Fairy', 54, 53, 105, '#7dffc7', None),
    ('Dragon Red', 171, 146, 244, '#ff7153', None),
    ('Halloween Black Cat', 32, 87, 82, '#df74ff', None),
    ('Mountain Owl', 37, 46, 97, '#ff841b', FIRE),
    ('Mountain Black Wolf', 39, 91, 105, '#7194ff', ('#090d22', '#657dd0', '#eaefff')),
    ('Forest Fairy Filia', 58, 46, 106, '#80e9c2', None),
    ('Dragon Wyvern Red', 131, 135, 206, '#ff5e39', None),
    ('Fire Sabretooth', 47, 98, 128, '#bb5dff', ('#08091c', '#543582', '#f7d8ff')),
    ('Boss Parrot King', 193, 221, 231, '#ff6912', FIRE),
    ('Mountain Winter Wolf', 35, 91, 94, '#75eaff', ('#12234a', '#79b0df', '#ffffff')),
    ('Light Wolf', 55, 111, 121, '#6dd2ff', None),
    ('Corrupted Void Fire Wolf', 51, 56, 125, '#499fff', ICE),
    ('Megapack II Forest Six-Wing Fairy', 57, 53, 107, '#c6ff8c', None),
    ('Light Angel Maiden', 83, 87, 136, '#ffde78', None),
    ('Dragon King Red', 165, 365, 273, '#ff7943', None),
]
SIZE = 160


def portrait(archive, name, x, y, side, glow, ramp):
    path = f'Aekashics Librarium Static Battlers/Frontview Batch Battlers/{name}.png'
    source = Image.open(BytesIO(archive.read(path))).convert('RGBA')
    source = source.crop(source.getbbox())
    left, top = x - side // 2, y - side // 2
    face = source.crop((left, top, left + side, top + side))
    if ramp:
        alpha = face.getchannel('A')
        gray = ImageOps.autocontrast(face.convert('L'), mask=alpha)
        dark, mid, light = ramp
        original = face
        face = ImageOps.colorize(gray, dark, light, mid, midpoint=105)
        face.putalpha(alpha)
        if (name.startswith('Mountain ') and name.endswith('Wolf')) or name == 'Fire Sabretooth':
            # Keep the warm eye accents distinct from the cool coat.
            face = Image.blend(face, original, 0.32)
    face = face.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    # Bake lighting into the game UI rather than applying a filter during combat.
    background = ImageOps.colorize(Image.radial_gradient('L'), '#31445d', '#060a16')
    background = background.resize(face.size)
    halo = face.getchannel('A').filter(ImageFilter.GaussianBlur(12))
    background.paste(glow, (0, 0, SIZE, SIZE), halo)
    background.paste(face, mask=face.getchannel('A'))
    return background


def main(path):
    sheet = Image.new('RGB', (SIZE * 4, SIZE * 4))
    with ZipFile(path) as archive:
        for index, entry in enumerate(PORTRAITS):
            sheet.paste(portrait(archive, *entry), (index % 4 * SIZE, index // 4 * SIZE))
    sheet.save(Path(__file__).resolve().parents[1] / 'assets/icon/companions.webp', quality=92, method=6)


if __name__ == '__main__':
    main(sys.argv[1])