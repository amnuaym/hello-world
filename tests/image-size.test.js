/*
 * Unit tests for tools/image-size.js, with real image headers built byte by byte.
 * Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { readImageSize } = require(path.join(__dirname, "..", "tools", "image-size.js"));

/** A minimal PNG header: signature + IHDR chunk with the given size. */
function pngHeader(width, height) {
	const bytes = new Uint8Array(33);
	bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	return bytes;
}

/** A minimal JPEG: SOI, an APP0 segment, optional fill bytes, then a frame header (SOFn). */
function jpegHeader(width, height, frameMarker = 0xC0, fill = 0) {
	const app0 = [0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00];
	const sof = [0xFF, frameMarker, 0x00, 0x0B, 0x08, height >> 8, height & 0xFF, width >> 8, width & 0xFF, 0x01, 0x01, 0x11, 0x00];
	return Uint8Array.from([0xFF, 0xD8, ...app0, ...Array(fill).fill(0xFF), ...sof]);
}

test("reads PNG width and height, including the largest values", () => {
	assert.deepEqual({ ...readImageSize(pngHeader(1920, 1080)) }, { mediaType: "image/png", width: 1920, height: 1080 });
	assert.equal(readImageSize(pngHeader(0xFFFFFFFF, 1)).width, 0xFFFFFFFF);
});

test("reads JPEG size from baseline and progressive frame headers, after other segments and fill bytes", () => {
	assert.deepEqual({ ...readImageSize(jpegHeader(1920, 1080)) }, { mediaType: "image/jpeg", width: 1920, height: 1080 });
	assert.equal(readImageSize(jpegHeader(1, 65535, 0xC2)).height, 65535);
	assert.equal(readImageSize(jpegHeader(640, 480, 0xC0, 3)).width, 640);
});

test("refuses things that are not images or have no usable size", () => {
	assert.throws(() => readImageSize([0xFF, 0xD8]), TypeError);
	assert.throws(() => readImageSize("png"), TypeError);
	assert.throws(() => readImageSize(new Uint8Array(0)), RangeError);
	assert.throws(() => readImageSize(new TextEncoder().encode("<svg></svg>")), RangeError);
	assert.throws(() => readImageSize(pngHeader(0, 10)), RangeError);
	const notIhdr = pngHeader(5, 5); notIhdr[12] = 0x58;
	assert.throws(() => readImageSize(notIhdr), RangeError);
	assert.throws(() => readImageSize(jpegHeader(0, 10)), RangeError);
	assert.throws(() => readImageSize(Uint8Array.from([0xFF, 0xD8, 0xFF, 0xD9])), RangeError, "end of image before any frame");
	assert.throws(() => readImageSize(Uint8Array.from([0xFF, 0xD8, 0x00, 0x00, 0x00])), RangeError, "garbage instead of a marker");
	assert.throws(() => readImageSize(Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x01])), RangeError, "bad segment length");
	assert.throws(() => readImageSize(jpegHeader(10, 10).subarray(0, 12)), RangeError, "cut off inside the frame header");
});

test("does not change the input bytes", () => {
	const bytes = jpegHeader(100, 50);
	const copy = Uint8Array.from(bytes);
	readImageSize(bytes);
	assert.deepEqual(bytes, copy);
});
