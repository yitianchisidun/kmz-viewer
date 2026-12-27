"""Rebuild the bundled NGA EGM96 grid from the public-domain PROJ GeoTIFF."""
import hashlib
from pathlib import Path
import zlib

import numpy as np
from PIL import Image

source = Path('vendor/egm96/grid.tif')
assert hashlib.sha256(source.read_bytes()).hexdigest() == 'db493027562c9b004d7220fa881f5603adada4e1c5029b933fa7de4547b0e78d'
grid = np.asarray(Image.open(source))
assert grid.shape == (721, 1440)
delta = np.rint(grid * 100).astype('<i2')
delta[:, 1:] -= delta[:, :-1]
delta[1:] -= delta[:-1]
Path('src/data/egm96.z').write_bytes(zlib.compress(delta.tobytes(), 6))

# Mapzen Terrarium tile 12/3392/1688, converted losslessly to integer meters.
tile = Path('vendor/egm96/mountain.png')
assert hashlib.sha256(tile.read_bytes()).hexdigest() == '778bde33ddfcb9ac7f77dcb41eb60582ebbab3d0c997475ab98d1355cb462c40'
rgb = np.asarray(Image.open(tile)).astype(float)
dem = rgb[:,:,0]*256 + rgb[:,:,1] + rgb[:,:,2]/256 - 32768
assert np.array_equal(dem, dem.astype('<i2'))
Path('src/data/mountain.z').write_bytes(zlib.compress(dem.astype('<i2').tobytes(), 9))
