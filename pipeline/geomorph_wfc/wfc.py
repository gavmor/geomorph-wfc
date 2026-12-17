"""Wave function collapse over a TileSet: observe the lowest-entropy cell,
collapse it, propagate arc consistency, backtrack on contradiction.

State is one boolean row per cell over all chunks ("which chunks are still
possible here"). Plain WFC implementations restart on contradiction; here the
decisions are kept on a stack so a dead end only undoes the last choice(s),
bounded by `max_backtracks`.
"""

from __future__ import annotations

import numpy as np

from .tileset import DIRS, OPPOSITE, TileSet


class Contradiction(Exception):
    pass


class Solver:
    def __init__(self, ts: TileSet, width: int, height: int, mask: np.ndarray | None = None,
                 seed: int | None = None, free: bool = False, empty_weight: float = 0.15):
        self.ts = ts
        self.w, self.h = width, height
        self.rng = np.random.default_rng(seed)
        self.weight = ts.weight.copy()
        self.weight[ts.empty] = empty_weight
        if mask is None:
            mask = np.ones((height, width), dtype=bool)
        assert mask.shape == (height, width)
        self.mask = mask
        self._cache: dict[tuple, np.ndarray] = {}
        self.poss = np.ones((width * height, ts.n), dtype=bool)
        for y in range(height):
            for x in range(width):
                c = y * width + x
                if mask[y, x]:
                    if not free:  # free mode: the solver may also leave this cell empty
                        self.poss[c, ts.empty] = False
                else:
                    self.poss[c, :] = False
                    self.poss[c, ts.empty] = True
                for d, (dx, dy) in enumerate(DIRS):
                    nx, ny = x + dx, y + dy
                    if not (0 <= nx < width and 0 <= ny < height):
                        self.poss[c] &= ts.border_ok[d]
        self.backtracks = 0

    def require(self, x: int, y: int, allowed: np.ndarray) -> None:
        """Pre-constrain cell (x, y) to the chunks in `allowed` before solving."""
        self.poss[y * self.w + x] &= allowed

    def require_somewhere(self, allowed: np.ndarray) -> bool:
        """Constrain some random cell to `allowed`, picking one where that is
        still arc-consistent with everything required so far. False if none."""
        cells = self.rng.permutation(np.argwhere(self.mask))
        for y, x in cells:
            c = int(y) * self.w + int(x)
            trial = self.poss.copy()
            trial[c] &= allowed
            if not trial[c].any():
                continue
            try:
                self._propagate(trial, list(range(len(trial))))
            except Contradiction:
                continue
            self.poss = trial
            return True
        return False

    # -- propagation ----------------------------------------------------------
    def _allowed(self, row: np.ndarray, d: int) -> np.ndarray:
        """Chunks that may sit in direction d of any chunk still possible in `row`."""
        ts = self.ts
        idx = np.flatnonzero(row)
        out = np.zeros(ts.n, dtype=bool)
        for profile in range(4):
            sub = idx[ts.profile[idx] == profile]
            if len(sub) == 0:
                continue
            nonport = sub[~ts.port[d, sub]]
            ext = np.unique(ts.ext_id[d, nonport])
            key = (d, profile, ext.tobytes())
            hit = self._cache.get(key)
            if hit is None:
                ext_only = ext[ext >= 0]
                hit = ts.sock_ok[d][ext_only].any(axis=0) if len(ext_only) else np.zeros(ts.n, dtype=bool)
                if profile & 1:  # personnel next to loud is forbidden
                    hit &= ~ts.loud
                if profile & 2:  # loud next to personnel is forbidden
                    hit &= ~ts.personnel
                if len(self._cache) > 20000:
                    self._cache.clear()
                self._cache[key] = hit
            out |= hit
        partners = ts.partner[d, idx]
        out[partners[partners >= 0]] = True
        if ts.port[d, idx].any():  # engine exhaust may only face empty space
            out[ts.empty] = True
        return out

    def _propagate(self, poss: np.ndarray, start: list[int]) -> None:
        stack = list(start)
        queued = set(stack)
        while stack:
            c = stack.pop()
            queued.discard(c)
            x, y = c % self.w, c // self.w
            for d, (dx, dy) in enumerate(DIRS):
                nx, ny = x + dx, y + dy
                if not (0 <= nx < self.w and 0 <= ny < self.h):
                    continue
                nc = ny * self.w + nx
                new = poss[nc] & self._allowed(poss[c], d)
                cnt = new.sum()
                if cnt == 0:
                    raise Contradiction(nc)
                if cnt != poss[nc].sum():
                    poss[nc] = new
                    if nc not in queued:
                        stack.append(nc)
                        queued.add(nc)

    # -- search ---------------------------------------------------------------
    def _pick_cell(self, poss: np.ndarray) -> int | None:
        counts = poss.sum(axis=1)
        open_cells = np.flatnonzero(counts > 1)
        if len(open_cells) == 0:
            return None
        w = self.weight
        ent = np.empty(len(open_cells))
        for k, c in enumerate(open_cells):
            p = w[poss[c]]
            ent[k] = np.log(p.sum()) - (p * np.log(p)).sum() / p.sum()
        ent += self.rng.random(len(open_cells)) * 1e-6
        return int(open_cells[ent.argmin()])

    def _choose(self, poss: np.ndarray, c: int, banned: set[int]) -> int | None:
        idx = [k for k in np.flatnonzero(poss[c]) if k not in banned]
        if not idx:
            return None
        p = self.weight[idx]
        return int(self.rng.choice(idx, p=p / p.sum()))

    def solve(self, max_backtracks: int = 200) -> np.ndarray | None:
        """Return an (h, w) array of chunk indices, or None if the budget ran out."""
        poss = self.poss.copy()
        if (poss.sum(axis=1) == 0).any():
            return None
        try:
            self._propagate(poss, list(range(len(poss))))
        except Contradiction:
            return None
        stack: list[tuple[np.ndarray, int, set[int]]] = []
        while True:
            c = self._pick_cell(poss)
            if c is None:
                return poss.argmax(axis=1).reshape(self.h, self.w)
            banned: set[int] = set()
            snapshot = poss.copy()
            while True:
                k = self._choose(snapshot, c, banned)
                if k is None:  # every option at this cell failed: undo previous decision
                    if not stack:
                        return None
                    snapshot, c, banned = stack.pop()
                    continue
                trial = snapshot.copy()
                trial[c] = False
                trial[c, k] = True
                try:
                    self._propagate(trial, [c])
                except Contradiction:
                    banned.add(k)
                    self.backtracks += 1
                    if self.backtracks > max_backtracks:
                        return None
                    continue
                stack.append((snapshot, c, banned | {k}))
                poss = trial
                break
