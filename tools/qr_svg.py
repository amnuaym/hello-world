#!/usr/bin/env python3
"""Make a QR code as an SVG image, using only the Python standard library.

Scope (kept small on purpose):
  * byte mode (any UTF-8 text, such as a web address),
  * error correction level M (about 15% of the code can be damaged and still read),
  * versions 1 to 10 (up to 213 bytes at level M).

The steps follow the QR code standard ISO/IEC 18004:
  1. encode the text into data codewords (bytes),
  2. add Reed-Solomon error correction codewords and interleave the blocks,
  3. draw the fixed patterns (finders, timing, alignment) and the data,
  4. try all 8 masks and keep the one with the lowest penalty score,
  5. write the result as SVG (Scalable Vector Graphics).

Usage:
  python3 tools/qr_svg.py "https://amnuay.net" images/qr-amnuay-net.svg
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Callable, Sequence

# ---------------------------------------------------------------------------
# Tables for error correction level M, versions 1..10 (index 0 is unused).
# Source: ISO/IEC 18004 table 9 (error correction characteristics).
# ---------------------------------------------------------------------------
ECC_CODEWORDS_PER_BLOCK_M = (None, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26)
NUM_BLOCKS_M = (None, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5)
MIN_VERSION, MAX_VERSION = 1, 10
FORMAT_BITS_LEVEL_M = 0b00  # The two level bits the standard gives to M.
BYTE_MODE = 0b0100

Matrix = list[list[bool]]


# ---------------------------------------------------------------------------
# Size helpers
# ---------------------------------------------------------------------------
def symbol_size(version: int) -> int:
    """Modules (squares) per side: 21 for version 1, plus 4 per version."""
    _check_version(version)
    return version * 4 + 17


def raw_data_modules(version: int) -> int:
    """Modules left for data and error correction once fixed patterns are drawn."""
    _check_version(version)
    result = (16 * version + 128) * version + 64
    if version >= 2:
        alignment_count = version // 7 + 2
        result -= (25 * alignment_count - 10) * alignment_count - 55
        if version >= 7:
            result -= 36  # Two version information areas of 18 modules each.
    return result


def data_codeword_capacity(version: int) -> int:
    """Bytes of data that fit at level M (total codewords minus error correction)."""
    return raw_data_modules(version) // 8 - ECC_CODEWORDS_PER_BLOCK_M[version] * NUM_BLOCKS_M[version]


def alignment_positions(version: int) -> tuple[int, ...]:
    """Row and column centres of the alignment patterns (empty for version 1)."""
    _check_version(version)
    if version == 1:
        return ()
    count = version // 7 + 2
    step = (version * 4 + count * 2 + 1) // (count * 2 - 2) * 2
    last = symbol_size(version) - 7
    positions = [last - step * i for i in range(count - 1)]
    return tuple([6] + sorted(positions))


def _check_version(version: int) -> None:
    if not isinstance(version, int) or isinstance(version, bool):
        raise TypeError(f"version must be an int, got {type(version).__name__}")
    if not MIN_VERSION <= version <= MAX_VERSION:
        raise ValueError(f"version must be from {MIN_VERSION} to {MAX_VERSION}, got {version}")


# ---------------------------------------------------------------------------
# Step 1: data codewords
# ---------------------------------------------------------------------------
def choose_version(byte_count: int) -> int:
    """Smallest version whose level M capacity holds byte_count bytes in byte mode."""
    if byte_count < 0:
        raise ValueError("byte_count must be 0 or more")
    for version in range(MIN_VERSION, MAX_VERSION + 1):
        count_bits = 8 if version <= 9 else 16
        needed_bits = 4 + count_bits + 8 * byte_count
        if byte_count < (1 << count_bits) and needed_bits <= data_codeword_capacity(version) * 8:
            return version
    raise ValueError(f"{byte_count} bytes is too long for a version {MAX_VERSION} level M QR code")


def encode_data_codewords(data: bytes, version: int) -> tuple[int, ...]:
    """Mode, length, data, terminator and padding, packed into whole bytes."""
    if not isinstance(data, (bytes, bytearray)):
        raise TypeError("data must be bytes")
    capacity_bits = data_codeword_capacity(version) * 8
    count_bits = 8 if version <= 9 else 16
    bits: list[int] = []

    def append(value: int, length: int) -> None:
        bits.extend((value >> shift) & 1 for shift in range(length - 1, -1, -1))

    append(BYTE_MODE, 4)
    append(len(data), count_bits)
    for byte in data:
        append(byte, 8)
    if len(bits) > capacity_bits:
        raise ValueError("data does not fit in this version")
    append(0, min(4, capacity_bits - len(bits)))  # Terminator.
    append(0, -len(bits) % 8)  # Pad to a whole byte.
    codewords = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad_bytes = (0xEC, 0x11)  # The standard's two pad bytes, used in turn.
    padding_needed = capacity_bits // 8 - len(codewords)
    codewords.extend(pad_bytes[i % 2] for i in range(padding_needed))
    return tuple(codewords)


# ---------------------------------------------------------------------------
# Step 2: Reed-Solomon error correction over GF(256), polynomial 0x11D
# ---------------------------------------------------------------------------
def gf_multiply(x: int, y: int) -> int:
    """Multiply two field elements (Russian peasant method, reduced by 0x11D)."""
    if not (0 <= x <= 255 and 0 <= y <= 255):
        raise ValueError("field elements must be from 0 to 255")
    result = 0
    for shift in range(7, -1, -1):
        result = (result << 1) ^ ((result >> 7) * 0x11D)
        result ^= ((y >> shift) & 1) * x
    return result


def rs_generator(degree: int) -> tuple[int, ...]:
    """Coefficients of (x - 1)(x - 2)(x - 4)… with degree factors, highest power dropped."""
    if not 1 <= degree <= 255:
        raise ValueError("degree must be from 1 to 255")
    coefficients = [0] * (degree - 1) + [1]
    root = 1
    for _ in range(degree):
        for j in range(degree):
            coefficients[j] = gf_multiply(coefficients[j], root)
            if j + 1 < degree:
                coefficients[j] ^= coefficients[j + 1]
        root = gf_multiply(root, 0x02)
    return tuple(coefficients)


def rs_remainder(data: Sequence[int], generator: Sequence[int]) -> tuple[int, ...]:
    """Error correction codewords: the remainder of data(x) * x^n divided by the generator."""
    remainder = [0] * len(generator)
    for byte in data:
        factor = byte ^ remainder.pop(0)
        remainder.append(0)
        for i, coefficient in enumerate(generator):
            remainder[i] ^= gf_multiply(coefficient, factor)
    return tuple(remainder)


def add_error_correction(data: Sequence[int], version: int) -> tuple[int, ...]:
    """Split data into blocks, add error correction to each, and interleave them."""
    if len(data) != data_codeword_capacity(version):
        raise ValueError("data length must equal the version's data capacity")
    block_count = NUM_BLOCKS_M[version]
    ecc_length = ECC_CODEWORDS_PER_BLOCK_M[version]
    total_codewords = raw_data_modules(version) // 8
    short_block_count = block_count - total_codewords % block_count
    short_block_length = total_codewords // block_count
    generator = rs_generator(ecc_length)

    blocks: list[list[int]] = []
    start = 0
    for index in range(block_count):
        length = short_block_length - ecc_length + (0 if index < short_block_count else 1)
        block_data = list(data[start:start + length])
        start += length
        ecc = rs_remainder(block_data, generator)
        if index < short_block_count:
            block_data.append(-1)  # Placeholder so every block has the same length.
        blocks.append(block_data + list(ecc))

    result: list[int] = []
    for i in range(len(blocks[0])):
        for index, block in enumerate(blocks):
            if i != short_block_length - ecc_length or index >= short_block_count:
                result.append(block[i])
    return tuple(result)


# ---------------------------------------------------------------------------
# Step 3: drawing
# ---------------------------------------------------------------------------
def format_bits(mask: int) -> int:
    """15-bit format information for level M and the given mask (BCH code, XOR 0x5412)."""
    if not 0 <= mask <= 7:
        raise ValueError("mask must be from 0 to 7")
    data = FORMAT_BITS_LEVEL_M << 3 | mask
    remainder = data
    for _ in range(10):
        remainder = (remainder << 1) ^ ((remainder >> 9) * 0x537)
    return (data << 10 | remainder) ^ 0x5412


def version_bits(version: int) -> int:
    """18-bit version information (versions 7 and up), Golay code."""
    _check_version(version)
    remainder = version
    for _ in range(12):
        remainder = (remainder << 1) ^ ((remainder >> 11) * 0x1F25)
    return version << 12 | remainder


class _Canvas:
    """Mutable drawing surface used only while building one symbol."""

    def __init__(self, version: int) -> None:
        self.size = symbol_size(version)
        self.dark: Matrix = [[False] * self.size for _ in range(self.size)]
        self.fixed: Matrix = [[False] * self.size for _ in range(self.size)]

    def set_fixed(self, x: int, y: int, dark: bool) -> None:
        self.dark[y][x] = dark
        self.fixed[y][x] = True


def _draw_function_patterns(canvas: _Canvas, version: int) -> None:
    size = canvas.size
    for i in range(size):  # Timing patterns.
        canvas.set_fixed(6, i, i % 2 == 0)
        canvas.set_fixed(i, 6, i % 2 == 0)
    for cx, cy in ((3, 3), (size - 4, 3), (3, size - 4)):  # Finder patterns and separators.
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                x, y = cx + dx, cy + dy
                if 0 <= x < size and 0 <= y < size:
                    canvas.set_fixed(x, y, max(abs(dx), abs(dy)) not in (2, 4))
    positions = alignment_positions(version)
    last = len(positions) - 1
    for i, cx in enumerate(positions):
        for j, cy in enumerate(positions):
            if (i, j) in ((0, 0), (0, last), (last, 0)):
                continue  # These places hold finder patterns.
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    canvas.set_fixed(cx + dx, cy + dy, max(abs(dx), abs(dy)) != 1)
    _draw_format_bits(canvas, 0)  # Reserve the areas; real bits are drawn after masking.
    if version >= 7:
        bits = version_bits(version)
        for i in range(18):
            dark = (bits >> i) & 1 == 1
            a, b = size - 11 + i % 3, i // 3
            canvas.set_fixed(a, b, dark)
            canvas.set_fixed(b, a, dark)


def _draw_format_bits(canvas: _Canvas, mask: int) -> None:
    bits = format_bits(mask)
    size = canvas.size

    def bit(i: int) -> bool:
        return (bits >> i) & 1 == 1

    for i in range(6):
        canvas.set_fixed(8, i, bit(i))
    canvas.set_fixed(8, 7, bit(6))
    canvas.set_fixed(8, 8, bit(7))
    canvas.set_fixed(7, 8, bit(8))
    for i in range(9, 15):
        canvas.set_fixed(14 - i, 8, bit(i))
    for i in range(8):
        canvas.set_fixed(size - 1 - i, 8, bit(i))
    for i in range(8, 15):
        canvas.set_fixed(8, size - 15 + i, bit(i))
    canvas.set_fixed(8, size - 8, True)  # The "dark module", always dark.


def data_module_order(size: int, fixed: Matrix) -> tuple[tuple[int, int], ...]:
    """(x, y) of every non-fixed module in the standard zigzag reading order."""
    order: list[tuple[int, int]] = []
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5  # Skip the vertical timing pattern column.
        upward = ((right + 1) & 2) == 0
        for vertical in range(size):
            y = size - 1 - vertical if upward else vertical
            for j in range(2):
                x = right - j
                if not fixed[y][x]:
                    order.append((x, y))
        right -= 2
    return tuple(order)


MASKS: tuple[Callable[[int, int], bool], ...] = (
    lambda x, y: (x + y) % 2 == 0,
    lambda x, y: y % 2 == 0,
    lambda x, y: x % 3 == 0,
    lambda x, y: (x + y) % 3 == 0,
    lambda x, y: (x // 3 + y // 2) % 2 == 0,
    lambda x, y: x * y % 2 + x * y % 3 == 0,
    lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
    lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
)


# ---------------------------------------------------------------------------
# Step 4: mask choice
# ---------------------------------------------------------------------------
def penalty_score(dark: Matrix) -> int:
    """Penalty rules N1 to N4 from the standard; lower means easier to scan."""
    size = len(dark)
    score = 0
    lines = [row for row in dark] + [[dark[y][x] for y in range(size)] for x in range(size)]
    finder_like = ([True, False, True, True, True, False, True, False, False, False, False],
                   [False, False, False, False, True, False, True, True, True, False, True])
    for line in lines:
        run_colour, run_length = line[0], 1
        for value in line[1:]:  # N1: five or more same-colour modules in a row.
            if value == run_colour:
                run_length += 1
            else:
                if run_length >= 5:
                    score += 3 + run_length - 5
                run_colour, run_length = value, 1
        if run_length >= 5:
            score += 3 + run_length - 5
        for start in range(size - 10):  # N3: patterns that look like a finder.
            if list(line[start:start + 11]) in [list(p) for p in finder_like]:
                score += 40
    for y in range(size - 1):  # N2: 2x2 blocks of one colour.
        for x in range(size - 1):
            if dark[y][x] == dark[y][x + 1] == dark[y + 1][x] == dark[y + 1][x + 1]:
                score += 3
    total = size * size  # N4: balance of dark and light.
    dark_count = sum(sum(row) for row in dark)
    k = (abs(dark_count * 20 - total * 10) + total - 1) // total - 1
    score += max(k, 0) * 10
    return score


# ---------------------------------------------------------------------------
# Public entry points
# ---------------------------------------------------------------------------
def make_qr_matrix(text: str) -> tuple[tuple[bool, ...], ...]:
    """Build the QR code for text. Returns rows of booleans, True = dark."""
    if not isinstance(text, str):
        raise TypeError("text must be a string")
    if text == "":
        raise ValueError("text must not be empty")
    data = text.encode("utf-8")
    version = choose_version(len(data))
    codewords = add_error_correction(encode_data_codewords(data, version), version)

    canvas = _Canvas(version)
    _draw_function_patterns(canvas, version)
    order = data_module_order(canvas.size, canvas.fixed)
    bit_count = len(codewords) * 8
    for index, (x, y) in enumerate(order):
        # Remainder modules past the last codeword stay light, as the standard says.
        canvas.dark[y][x] = index < bit_count and (codewords[index >> 3] >> (7 - (index & 7))) & 1 == 1

    best: tuple[int, Matrix] | None = None
    for mask in range(8):
        trial = [row[:] for row in canvas.dark]
        for x, y in order:
            if MASKS[mask](x, y):
                trial[y][x] = not trial[y][x]
        trial_canvas = _Canvas(version)
        trial_canvas.dark, trial_canvas.fixed = trial, [row[:] for row in canvas.fixed]
        _draw_format_bits(trial_canvas, mask)
        score = penalty_score(trial_canvas.dark)
        if best is None or score < best[0]:
            best = (score, trial_canvas.dark)
    assert best is not None  # range(8) is never empty.
    return tuple(tuple(row) for row in best[1])


def matrix_to_svg(matrix: Sequence[Sequence[bool]], quiet_zone: int = 4, title: str = "QR code") -> str:
    """SVG with one module per unit and a light quiet zone around the code."""
    if quiet_zone < 4:
        raise ValueError("the standard needs a quiet zone of at least 4 modules")
    size = len(matrix)
    if size == 0 or any(len(row) != size for row in matrix):
        raise ValueError("matrix must be square and not empty")
    full = size + 2 * quiet_zone
    path = "".join(
        f"M{x + quiet_zone} {y + quiet_zone}h1v1h-1z"
        for y, row in enumerate(matrix) for x, dark in enumerate(row) if dark
    )
    safe_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {full} {full}" '
        f'shape-rendering="crispEdges" role="img" aria-label="{safe_title}">'
        f"<title>{safe_title}</title>"
        f'<rect width="{full}" height="{full}" fill="#FFFFFF"/>'
        f'<path fill="#0F172A" d="{path}"/></svg>\n'
    )


def main(argv: Sequence[str]) -> int:
    if len(argv) != 3:
        print("usage: qr_svg.py TEXT OUTPUT.svg", file=sys.stderr)
        return 2
    text, output = argv[1], Path(argv[2])
    svg = matrix_to_svg(make_qr_matrix(text), title=f"QR code for {text}")
    output.write_text(svg, encoding="utf-8")
    print(f"wrote {output}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
