#!/usr/bin/env node
/*
 * encrypt-private-images.js — encrypts pictures (for example slide images) for a private post.
 *
 * Usage:
 *   node tools/encrypt-private-images.js blog/private/files/file-YYYYMMDD IMAGE1.jpg IMAGE2.jpg … > images.json
 *
 * Each picture is written to PREFIX-1.enc.json, PREFIX-2.enc.json, … in the order
 * given, each with its own random key. Standard output gets a JSON list of "image"
 * blocks, KEYS INCLUDED, without alt text: add "alt" (required) and "caption" to
 * each, put them in the post's "blocks" in the plain-text posts.json (kept OUTSIDE
 * this public repository), then re-encrypt the posts with tools/encrypt-private-blog.js.
 *
 * Uses only Node.js built-ins.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const vault = require(path.join(__dirname, "..", "assets", "js", "private-vault.js"));
const { readImageSize } = require(path.join(__dirname, "image-size.js"));

async function encryptOne(sourcePath, outputPath, servedPath) {
	const bytes = new Uint8Array(fs.readFileSync(sourcePath));
	const size = readImageSize(bytes);
	const { sealed, key } = await vault.encryptFile(bytes, {
		subtle: webcrypto.subtle,
		randomBytes: (count) => webcrypto.getRandomValues(new Uint8Array(count))
	});
	const reopened = await vault.decryptFile(sealed, key, webcrypto.subtle);
	if (Buffer.compare(Buffer.from(reopened), Buffer.from(bytes)) !== 0) {
		throw new Error(`${sourcePath}: the encrypted file did not open back to the same bytes`);
	}
	fs.writeFileSync(outputPath, JSON.stringify(sealed) + "\n", "utf8");
	return { type: "image", path: servedPath, mediaType: size.mediaType, key, width: size.width, height: size.height };
}

async function main(argv) {
	if (argv.length < 4) {
		throw new Error("usage: node tools/encrypt-private-images.js blog/private/files/file-YYYYMMDD IMAGE1.jpg [IMAGE2.jpg …]");
	}
	const [, , prefix, ...sources] = argv;
	const repoRoot = path.resolve(__dirname, "..");
	const privateDir = path.join(repoRoot, "blog", "private");
	for (const source of sources) {
		if (path.resolve(source).startsWith(repoRoot + path.sep)) {
			throw new Error(`keep the original pictures outside the repository; it is public: ${source}`);
		}
	}
	const blocks = [];
	for (const [index, source] of sources.entries()) {
		const outputPath = path.resolve(`${prefix}-${index + 1}.enc.json`);
		const servedPath = path.relative(privateDir, outputPath).split(path.sep).join("/");
		const block = await encryptOne(source, outputPath, servedPath);
		// Check with the page's own rules (alt is added later, so use a stand-in here).
		vault.validatePayload({ posts: [{ title: "check", date: "2026-01-01", blocks: [{ ...block, alt: "check" }] }] });
		blocks.push(block);
	}
	process.stdout.write(JSON.stringify(blocks, null, "\t") + "\n");
	console.error(`wrote ${blocks.length} encrypted picture(s); the keys are in the printed list only`);
}

main(process.argv).catch((error) => {
	console.error(`encrypt-private-images: ${error.message}`);
	process.exitCode = 1;
});
