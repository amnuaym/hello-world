"""Unit tests for tools/qr_svg.py (standard library only).

Known values come from the QR code standard (ISO/IEC 18004) and the worked
example in the Thonky QR code tutorial: https://www.thonky.com/qr-code-tutorial/
The read-back tests decode the finished symbol the way a scanner would
(format bits, unmasking, zigzag order, Reed-Solomon check, byte mode).
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "tools"))

import qr_svg as qr  # noqa: E402  (path set just above)


def read_format_mask(matrix) -> int:
    """Read the 15 format bits next to the top-left finder and return the mask number."""
    bits = 0
    for i in range(6):
        bits |= matrix[i][8] << i
    bits |= matrix[7][8] << 6
    bits |= matrix[8][8] << 7
    bits |= matrix[8][7] << 8
    for i in range(9, 15):
        bits |= matrix[8][14 - i] << i
    matches = [mask for mask in range(8) if qr.format_bits(mask) == bits]
    if len(matches) != 1:
        raise AssertionError(f"format bits {bits:015b} match no level M mask")
    return matches[0]


def read_back(matrix) -> tuple[int, tuple[int, ...]]:
    """Read a matrix made by make_qr_matrix. Returns (version, all codewords in reading order)."""
    size = len(matrix)
    version = (size - 17) // 4
    mask = read_format_mask(matrix)
    fixed_canvas = qr._Canvas(version)
    qr._draw_function_patterns(fixed_canvas, version)
    order = qr.data_module_order(size, fixed_canvas.fixed)
    bits = [matrix[y][x] ^ qr.MASKS[mask](x, y) for x, y in order]
    total = qr.raw_data_modules(version) // 8
    codewords = tuple(int("".join("1" if b else "0" for b in bits[i * 8:i * 8 + 8]), 2) for i in range(total))
    return version, codewords


def gf_power(exponent: int) -> int:
    value = 1
    for _ in range(exponent):
        value = qr.gf_multiply(value, 2)
    return value


def syndromes(block: list[int], ecc_length: int) -> list[int]:
    """Evaluate the block polynomial at 2^0 … 2^(n-1); all zero means no errors."""
    result = []
    for i in range(ecc_length):
        x, value = gf_power(i), 0
        for coefficient in block:
            value = qr.gf_multiply(value, x) ^ coefficient
        result.append(value)
    return result


def deinterleave(codewords, version):
    """Undo the block interleaving. Returns a list of (data, ecc) per block."""
    block_count = qr.NUM_BLOCKS_M[version]
    ecc_length = qr.ECC_CODEWORDS_PER_BLOCK_M[version]
    total = len(codewords)
    short_count = block_count - total % block_count
    short_data = total // block_count - ecc_length
    # Short blocks come first; the long blocks after them hold one more data codeword.
    data_lengths = [short_data + (1 if i >= short_count else 0) for i in range(block_count)]
    data_blocks = [[] for _ in range(block_count)]
    position = 0
    for i in range(max(data_lengths)):
        for b in range(block_count):
            if i < data_lengths[b]:
                data_blocks[b].append(codewords[position])
                position += 1
    ecc_blocks = [[] for _ in range(block_count)]
    for _ in range(ecc_length):
        for b in range(block_count):
            ecc_blocks[b].append(codewords[position])
            position += 1
    return list(zip(data_blocks, ecc_blocks))


def decode_byte_mode(data_codewords: list[int], version: int) -> bytes:
    bits = "".join(f"{c:08b}" for c in data_codewords)
    if bits[:4] != "0100":
        raise AssertionError("not byte mode")
    count_bits = 8 if version <= 9 else 16
    length = int(bits[4:4 + count_bits], 2)
    start = 4 + count_bits
    return bytes(int(bits[start + 8 * i:start + 8 * i + 8], 2) for i in range(length))


class TestKnownValues(unittest.TestCase):
    def test_reed_solomon_matches_the_worked_example(self) -> None:
        # "HELLO WORLD" at 1-M from the Thonky tutorial (error correction coding page).
        data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]
        self.assertEqual(qr.rs_remainder(data, qr.rs_generator(10)),
                         (196, 35, 39, 119, 235, 215, 231, 226, 93, 23))

    def test_format_bits_match_the_standard_table(self) -> None:
        expected = {0: "101010000010010", 1: "101000100100101", 2: "101111001111100", 3: "101101101001011",
                    4: "100010111111001", 5: "100000011001110", 6: "100111110010111", 7: "100101010100000"}
        for mask, bits in expected.items():
            with self.subTest(mask=mask):
                self.assertEqual(f"{qr.format_bits(mask):015b}", bits)

    def test_version_bits_match_the_standard_table(self) -> None:
        self.assertEqual(f"{qr.version_bits(7):018b}", "000111110010010100")
        self.assertEqual(f"{qr.version_bits(10):018b}", "001010010011010011")

    def test_sizes_and_capacities(self) -> None:
        self.assertEqual(qr.symbol_size(1), 21)
        self.assertEqual(qr.symbol_size(10), 57)
        # Level M data codewords for versions 1..10 (ISO/IEC 18004 table 7).
        self.assertEqual([qr.data_codeword_capacity(v) for v in range(1, 11)],
                         [16, 28, 44, 64, 86, 108, 124, 154, 182, 216])

    def test_alignment_positions(self) -> None:
        self.assertEqual(qr.alignment_positions(1), ())
        self.assertEqual(qr.alignment_positions(2), (6, 18))
        self.assertEqual(qr.alignment_positions(7), (6, 22, 38))
        self.assertEqual(qr.alignment_positions(10), (6, 28, 50))

    def test_gf_multiply_basics(self) -> None:
        self.assertEqual(qr.gf_multiply(0, 200), 0)
        self.assertEqual(qr.gf_multiply(1, 200), 200)
        self.assertEqual(qr.gf_multiply(2, 128), 0x1D)  # x * x^7 = x^8 = 0x11D reduced.
        for a in (3, 77, 255):
            self.assertEqual(qr.gf_multiply(a, 9), qr.gf_multiply(9, a))


class TestRoundTrip(unittest.TestCase):
    """Build a symbol, then read it back like a scanner would."""

    TEXTS = ("https://amnuay.net", "a", "x" * 14, "x" * 15, "สวัสดี", "y" * 213)

    def test_every_text_reads_back_with_valid_error_correction(self) -> None:
        for text in self.TEXTS:
            with self.subTest(text=text[:20], length=len(text.encode())):
                matrix = qr.make_qr_matrix(text)
                version, codewords = read_back(matrix)
                self.assertEqual(version, qr.choose_version(len(text.encode("utf-8"))))
                blocks = deinterleave(codewords, version)
                data: list[int] = []
                for block_data, block_ecc in blocks:
                    self.assertEqual(syndromes(block_data + block_ecc, len(block_ecc)), [0] * len(block_ecc))
                    data.extend(block_data)
                self.assertEqual(decode_byte_mode(data, version).decode("utf-8"), text)

    def test_versions_grow_with_length(self) -> None:
        self.assertEqual(qr.choose_version(14), 1)
        self.assertEqual(qr.choose_version(15), 2)
        self.assertEqual(qr.choose_version(213), 10)

    def test_finder_patterns_and_dark_module(self) -> None:
        matrix = qr.make_qr_matrix("https://amnuay.net")
        size = len(matrix)
        expected_row = (True, True, True, True, True, True, True)
        for cx, cy in ((0, 0), (size - 7, 0), (0, size - 7)):
            self.assertEqual(matrix[cy][cx:cx + 7], expected_row)
            self.assertEqual(matrix[cy + 3][cx:cx + 7], (True, False, True, True, True, False, True))
        self.assertTrue(matrix[size - 8][8], "the dark module must be dark")

    def test_output_is_immutable_and_repeatable(self) -> None:
        first = qr.make_qr_matrix("https://amnuay.net")
        self.assertIsInstance(first, tuple)
        self.assertIsInstance(first[0], tuple)
        self.assertEqual(first, qr.make_qr_matrix("https://amnuay.net"))


class TestBadInput(unittest.TestCase):
    def test_text_checks(self) -> None:
        with self.assertRaises(TypeError):
            qr.make_qr_matrix(b"bytes")  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            qr.make_qr_matrix("")
        with self.assertRaises(ValueError):
            qr.make_qr_matrix("z" * 214)  # One byte over the version 10 limit.

    def test_number_checks(self) -> None:
        for bad in (0, 11, -1):
            with self.subTest(version=bad), self.assertRaises(ValueError):
                qr.symbol_size(bad)
        with self.assertRaises(TypeError):
            qr.symbol_size(True)  # type: ignore[arg-type]
        with self.assertRaises(TypeError):
            qr.symbol_size(2.0)  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            qr.format_bits(8)
        with self.assertRaises(ValueError):
            qr.gf_multiply(256, 1)
        with self.assertRaises(ValueError):
            qr.rs_generator(0)
        with self.assertRaises(ValueError):
            qr.choose_version(-1)
        with self.assertRaises(ValueError):
            qr.add_error_correction([0] * 5, 1)
        with self.assertRaises(TypeError):
            qr.encode_data_codewords("text", 1)  # type: ignore[arg-type]

    def test_svg_checks(self) -> None:
        with self.assertRaises(ValueError):
            qr.matrix_to_svg([], quiet_zone=4)
        with self.assertRaises(ValueError):
            qr.matrix_to_svg([[True, False]], quiet_zone=4)
        with self.assertRaises(ValueError):
            qr.matrix_to_svg([[True]], quiet_zone=3)


class TestSvgOutput(unittest.TestCase):
    def test_svg_has_title_quiet_zone_and_one_square_per_dark_module(self) -> None:
        matrix = qr.make_qr_matrix("https://amnuay.net")
        svg = qr.matrix_to_svg(matrix, title="QR <code> & more")
        full = len(matrix) + 8
        self.assertIn(f'viewBox="0 0 {full} {full}"', svg)
        self.assertIn("<title>QR &lt;code&gt; &amp; more</title>", svg)
        self.assertEqual(svg.count("h1v1h-1z"), sum(sum(row) for row in matrix))

    def test_committed_site_qr_matches_the_generator(self) -> None:
        """images/qr-amnuay-net.svg must be exactly what the tool makes today."""
        expected = qr.matrix_to_svg(qr.make_qr_matrix("https://amnuay.net"),
                                    title="QR code for https://amnuay.net")
        committed = (REPO_ROOT / "images" / "qr-amnuay-net.svg").read_text(encoding="utf-8")
        self.assertEqual(committed, expected)


if __name__ == "__main__":
    unittest.main()
