#!/usr/bin/env node
/*
 * encrypt-private-blog.js — encrypts the private blog posts for the website.
 *
 * Usage:
 *   node tools/encrypt-private-blog.js posts.json blog/private/posts.enc.json < password.txt
 *
 * The password is read from standard input (first line), never from the command
 * line, so it does not end up in shell history or process lists. Keep posts.json
 * (the plain text) OUT of this repository: the repository is public.
 *
 * Uses only Node.js built-ins (node:fs, node:crypto's Web Crypto API).
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const vault = require(path.join(__dirname, "..", "assets", "js", "private-vault.js"));

/** Read all of standard input and return its first line (the password). */
function readPasswordFromStdin() {
	if (process.stdin.isTTY) {
		throw new Error("pipe the password in on standard input, for example: < password.txt");
	}
	const text = fs.readFileSync(0, "utf8");
	const firstLine = text.split(/\r?\n/, 1)[0];
	if (firstLine === undefined || firstLine === "") {
		throw new Error("no password was given on standard input");
	}
	return firstLine;
}

async function main(argv) {
	if (argv.length !== 4) {
		throw new Error("usage: node tools/encrypt-private-blog.js INPUT.json OUTPUT.enc.json < password.txt");
	}
	const [, , inputPath, outputPath] = argv;
	const repoRoot = path.resolve(__dirname, "..");
	if (path.resolve(inputPath).startsWith(repoRoot + path.sep)) {
		throw new Error("keep the plain-text posts outside the repository; it is public");
	}
	const payload = JSON.parse(fs.readFileSync(inputPath, "utf8"));
	const password = readPasswordFromStdin();
	const sealed = await vault.encryptPayload(payload, password, {
		subtle: webcrypto.subtle,
		randomBytes: (count) => webcrypto.getRandomValues(new Uint8Array(count))
	});
	// Prove the file opens again with the same password before writing it.
	await vault.decryptVault(sealed, password, webcrypto.subtle);
	fs.writeFileSync(outputPath, JSON.stringify(sealed, null, "\t") + "\n", "utf8");
	console.log(`wrote ${outputPath} (${payload.posts.length} post(s))`);
}

main(process.argv).catch((error) => {
	console.error(`encrypt-private-blog: ${error.message}`);
	process.exitCode = 1;
});
