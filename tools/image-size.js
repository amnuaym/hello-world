/*
 * image-size.js — reads the width and height of a JPEG or PNG file from its header.
 * Pure function, Node.js built-ins only; used by tools/encrypt-private-images.js so
 * the page can reserve the right space for each picture before it is decrypted.
 *
 * Formats: PNG (IHDR chunk, https://www.w3.org/TR/png/#11IHDR) and JPEG (SOF0–SOF15
 * markers except DHT/JPG/DAC, https://www.w3.org/Graphics/JPEG/itu-t81.pdf, Table B.1).
 */
"use strict";

const PNG_SIGNATURE = Object.freeze([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

/**
 * @param {Uint8Array} bytes the whole file, or at least its header.
 * @returns {Readonly<{mediaType: string, width: number, height: number}>}
 * @throws {TypeError} when bytes is not a Uint8Array.
 * @throws {RangeError} when the data is not a readable JPEG or PNG.
 */
function readImageSize(bytes) {
	if (!(bytes instanceof Uint8Array)) {
		throw new TypeError("bytes must be a Uint8Array");
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length >= 24 && PNG_SIGNATURE.every((value, i) => bytes[i] === value)) {
		if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") {
			throw new RangeError("PNG file has no IHDR header");
		}
		return checked("image/png", view.getUint32(16), view.getUint32(20));
	}
	if (bytes.length >= 4 && bytes[0] === 0xFF && bytes[1] === 0xD8) {
		let offset = 2;
		while (offset + 4 <= bytes.length) {
			if (bytes[offset] !== 0xFF) {
				throw new RangeError(`JPEG marker expected at byte ${offset}`);
			}
			const marker = bytes[offset + 1];
			if (marker === 0xFF) { // Fill byte before a marker.
				offset += 1;
				continue;
			}
			if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { // Markers with no length.
				offset += 2;
				continue;
			}
			const length = view.getUint16(offset + 2);
			if (length < 2) {
				throw new RangeError(`JPEG segment at byte ${offset} has a bad length`);
			}
			const isStartOfFrame = marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC;
			if (isStartOfFrame) {
				if (offset + 9 > bytes.length) {
					break;
				}
				return checked("image/jpeg", view.getUint16(offset + 7), view.getUint16(offset + 5));
			}
			if (marker === 0xD9 || marker === 0xDA) { // End of image, or image data before any frame header.
				break;
			}
			offset += 2 + length;
		}
		throw new RangeError("JPEG file has no frame header with a size");
	}
	throw new RangeError("not a JPEG or PNG file");
}

function checked(mediaType, width, height) {
	if (width < 1 || height < 1) {
		throw new RangeError(`${mediaType} size must be at least 1 x 1`);
	}
	return Object.freeze({ mediaType, width, height });
}

module.exports = Object.freeze({ readImageSize });
