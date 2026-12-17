import numpy as np

from geomorph_wfc.sockets import MARGIN_PX, SQUARE_PX, edge_sockets, tile_squares


def blank(w_sq, h_sq):
    img = np.zeros((h_sq * SQUARE_PX + 2 * MARGIN_PX, w_sq * SQUARE_PX + 2 * MARGIN_PX, 4), dtype=np.uint8)
    return img


def ink(img, x0, y0, x1, y1):
    img[y0:y1, x0:x1] = (0, 0, 0, 255)


def test_tile_squares():
    assert tile_squares(blank(10, 10)) == (10, 10)
    assert tile_squares(blank(20, 10)) == (20, 10)
    assert tile_squares(np.zeros((500, 500, 4), dtype=np.uint8)) is None


def test_void_tile_has_all_void_sides():
    s = edge_sockets(blank(10, 10))
    assert set(s) == {"N", "E", "S", "W"}
    assert all(v == "_" * 40 for v in s.values())


def test_wall_with_door_gap():
    img = blank(10, 10)
    y = MARGIN_PX + 10 * SQUARE_PX  # south boundary
    ink(img, MARGIN_PX, y - 5, MARGIN_PX + 270, y + 5)  # wall, left part
    ink(img, MARGIN_PX + 330, y - 5, MARGIN_PX + 600, y + 5)  # wall, right part
    img[y - 5 : y + 5, MARGIN_PX + 270 : MARGIN_PX + 330] = (255, 255, 255, 255)  # door glyph
    s = edge_sockets(img)["S"]
    assert s == "#" * 18 + "." * 4 + "#" * 18
    assert s.count("_") == 0


def test_rotation_permutes_sides():
    img = blank(10, 10)
    ink(img, MARGIN_PX, MARGIN_PX - 5, MARGIN_PX + 600, MARGIN_PX + 5)  # north wall only
    s = edge_sockets(img)
    assert s["N"] == "#" * 40 and s["S"] == "_" * 40
    r = edge_sockets(np.rot90(img, 1))  # counter-clockwise: north wall ends up on the west
    assert r["W"] == "#" * 40 and r["N"] == "_" * 40
