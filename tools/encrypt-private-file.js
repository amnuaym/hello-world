#!/usr/bin/env node
/*
 * encrypt-private-file.js — encrypts a file (for example a slide deck) so a private
 * blog post can offer it for download.
 *
 * Usage:
 *   node tools/encrypt-private-file.js SOURCE-FILE blog/private/files/NAME.enc.json "Label" > attachment.json
 *   node tools/encrypt-private-file.js --locked SOURCE-FILE blog/private/files/NAME.enc.json "Label" < password.txt > attachment.json
 *
 * With --locked, the file is encrypted with its own password (first line of standard
 * input) instead of a random key, and the printed entry holds "locked": true and NO key:
 * visitors must type that second password to download it, even after unlocking the posts.
 *
 * The file gets its own new random key. The tool writes the encrypted file, and
 * prints to standard output the attachment entry, KEY INCLUDED, to paste into the
 * post's "attachments" list in the plain-text posts.json (kept OUTSIDE this public
 * repository). Then re-encrypt the posts with tools/encrypt-private-blog.js: the
 * key is then readable only with the blog password.
 *
 * Uses only Node.js built-ins (node:fs, node:path, node:crypto's Web Crypto API).
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const vault = require(path.join(__dirname, "..", "assets", "js", "private-vault.js"));

/** Media types for the file kinds a post is likely to offer. */
const MEDIA_TYPES = Object.freeze({
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".pdf": "application/pdf",
	".zip": "application/zip",
	".png": "image/png",
	".jpg": "image/jpeg"
});

/**
 * Work out the attachment's served path ("files/NAME.enc.json") from the output path.
 * @param {string} outputPath where the encrypted file is written.
 * @param {string} privateDir the blog/private folder.
 */
function servedPath(outputPath, privateDir) {
	const relative = path.relative(privateDir, path.resolve(outputPath)).split(path.sep).join("/");
	if (!/^files\/[a-z0-9][a-z0-9-]{0,100}\.enc\.json$/.test(relative)) {
		throw new Error("the output must be blog/private/files/NAME.enc.json, NAME in lower-case letters, digits and dashes");
	}
	return relative;
}

/** Read the first line of standard input (the file's own password). */
function readPasswordFromStdin() {
	if (process.stdin.isTTY) {
		throw new Error("with --locked, pipe the file's password in on standard input, for example: < password.txt");
	}
	const firstLine = fs.readFileSync(0, "utf8").split(/\r?\n/, 1)[0];
	if (firstLine === undefined || firstLine === "") {
		throw new Error("no password was given on standard input");
	}
	return firstLine;
}

async function main(argv) {
	const locked = argv[2] === "--locked";
	const args = locked ? [argv[0], argv[1], ...argv.slice(3)] : argv;
	if (args.length !== 5) {
		throw new Error('usage: node tools/encrypt-private-file.js [--locked] SOURCE-FILE blog/private/files/NAME.enc.json "Label"');
	}
	const [, , sourcePath, outputPath, label] = args;
	const repoRoot = path.resolve(__dirname, "..");
	if (path.resolve(sourcePath).startsWith(repoRoot + path.sep)) {
		throw new Error("keep the original file outside the repository; it is public");
	}
	const extension = path.extname(sourcePath).toLowerCase();
	const mediaType = MEDIA_TYPES[extension];
	if (mediaType === undefined) {
		throw new Error(`unknown file type "${extension}"; known: ${Object.keys(MEDIA_TYPES).join(" ")}`);
	}
	const bytes = new Uint8Array(fs.readFileSync(sourcePath));
	const tools = {
		subtle: webcrypto.subtle,
		randomBytes: (count) => webcrypto.getRandomValues(new Uint8Array(count))
	};
	let sealed;
	let key;
	let reopened;
	if (locked) {
		const password = readPasswordFromStdin();
		sealed = await vault.encryptFileWithPassword(bytes, password, tools);
		reopened = await vault.decryptFileWithPassword(sealed, password, webcrypto.subtle);
	} else {
		({ sealed, key } = await vault.encryptFile(bytes, tools));
		reopened = await vault.decryptFile(sealed, key, webcrypto.subtle);
	}
	// Prove the file opens again, byte for byte, before writing it.
	if (Buffer.compare(Buffer.from(reopened), Buffer.from(bytes)) !== 0) {
		throw new Error("the encrypted file did not open back to the same bytes");
	}
	const attachment = {
		label,
		path: servedPath(outputPath, path.join(repoRoot, "blog", "private")),
		fileName: path.basename(sourcePath),
		mediaType,
		bytes: bytes.length,
		...(locked ? { locked: true } : { key })
	};
	// Check the entry with the same rules the page uses, so a bad name fails here, not in the browser.
	vault.validatePayload({ posts: [{ title: "check", date: "2026-01-01", paragraphs: ["check"], attachments: [attachment] }] });
	fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
	fs.writeFileSync(outputPath, JSON.stringify(sealed) + "\n", "utf8");
	process.stdout.write(JSON.stringify(attachment, null, "\t") + "\n");
	console.error(locked
		? `wrote ${outputPath} (${bytes.length} bytes, locked with its own password; no key printed)`
		: `wrote ${outputPath} (${bytes.length} bytes encrypted); the key is in the printed entry only`);
}

main(process.argv).catch((error) => {
	console.error(`encrypt-private-file: ${error.message}`);
	process.exitCode = 1;
});
