/*
 * Unit tests for assets/js/private-vault.js.
 * Real encryption with Node's built-in Web Crypto (the same API browsers use); no mocks.
 * Uses the lowest allowed iteration count where speed matters; one test checks the default.
 * Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { webcrypto } = require("node:crypto");

const vault = require(path.join(__dirname, "..", "assets", "js", "private-vault.js"));

const subtle = webcrypto.subtle;
const randomBytes = (count) => webcrypto.getRandomValues(new Uint8Array(count));
const FAST = Object.freeze({ subtle, randomBytes, iterations: 100000 });
const PASSWORD = "correct horse battery";
const sample = Object.freeze({
	posts: [{ title: "Hello", date: "2026-12-16", paragraphs: ["First paragraph.", "สวัสดี — second."] }]
});

/* ---------- round trip ---------- */

test("encrypt then decrypt gives back the same posts, including Thai text", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	const opened = await vault.decryptVault(sealed, PASSWORD, subtle);
	assert.deepEqual(JSON.parse(JSON.stringify(opened)), sample);
	assert.ok(Object.isFrozen(opened) && Object.isFrozen(opened.posts[0]) && Object.isFrozen(opened.posts[0].paragraphs));
});

test("the encrypted file contains no plain text of the posts or the password", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	const text = JSON.stringify(sealed);
	for (const secret of ["Hello", "First paragraph", PASSWORD, "สวัสดี"]) {
		assert.ok(!text.includes(secret), `found "${secret}" in the encrypted file`);
	}
});

test("default settings use 600,000 iterations (OWASP recommendation)", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, { subtle, randomBytes });
	assert.equal(sealed.kdf.iterations, 600000);
	assert.equal(vault.DEFAULT_ITERATIONS, 600000);
});

test("two encryptions of the same posts differ (fresh salt and IV each time)", async () => {
	const a = await vault.encryptPayload(sample, PASSWORD, FAST);
	const b = await vault.encryptPayload(sample, PASSWORD, FAST);
	assert.notEqual(a.kdf.salt, b.kdf.salt);
	assert.notEqual(a.cipher.iv, b.cipher.iv);
	assert.notEqual(a.data, b.data);
});

test("an empty list of posts is allowed", async () => {
	const sealed = await vault.encryptPayload({ posts: [] }, PASSWORD, FAST);
	assert.deepEqual([...(await vault.decryptVault(sealed, PASSWORD, subtle)).posts], []);
});

/* ---------- wrong password and tampering ---------- */

test("a wrong password is refused with WrongPasswordError", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	for (const guess of ["correct horse batterY", "correct horse battery ", "x"]) {
		await assert.rejects(vault.decryptVault(sealed, guess, subtle), vault.WrongPasswordError);
	}
});

test("changing one byte of the encrypted data is detected", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	const bytes = vault.base64ToBytes(sealed.data);
	bytes[3] ^= 0x01;
	const tampered = { ...sealed, data: vault.bytesToBase64(bytes) };
	await assert.rejects(vault.decryptVault(tampered, PASSWORD, subtle), vault.WrongPasswordError);
});

test("changing the salt or IV is detected", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	const otherSalt = vault.bytesToBase64(randomBytes(16));
	const otherIv = vault.bytesToBase64(randomBytes(12));
	await assert.rejects(vault.decryptVault({ ...sealed, kdf: { ...sealed.kdf, salt: otherSalt } }, PASSWORD, subtle), vault.WrongPasswordError);
	await assert.rejects(vault.decryptVault({ ...sealed, cipher: { ...sealed.cipher, iv: otherIv } }, PASSWORD, subtle), vault.WrongPasswordError);
});

test("an empty password is refused before any work", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	await assert.rejects(vault.decryptVault(sealed, "", subtle), TypeError);
});

/* ---------- input checks ---------- */

test("encrypt refuses short passwords and bad settings", async () => {
	await assert.rejects(vault.encryptPayload(sample, "short", FAST), RangeError);
	await assert.rejects(vault.encryptPayload(sample, 12345678, FAST), RangeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, { ...FAST, iterations: 99999 }), RangeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, { ...FAST, iterations: 1.5e5 + 0.5 }), RangeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, null), TypeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, { subtle }), TypeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, { randomBytes, iterations: 100000 }), TypeError);
	await assert.rejects(vault.encryptPayload(sample, PASSWORD, { ...FAST, randomBytes: () => new Uint8Array(3) }), TypeError);
});

test("validatePayload checks every field", () => {
	const good = { title: "T", date: "2026-12-16", paragraphs: ["p"] };
	const bad = [
		[null, TypeError], [[], TypeError], [{}, TypeError], [{ posts: "x" }, TypeError],
		[{ posts: [null] }, TypeError],
		[{ posts: [{ ...good, title: "" }] }, RangeError],
		[{ posts: [{ ...good, title: "   " }] }, RangeError],
		[{ posts: [{ ...good, title: 5 }] }, TypeError],
		[{ posts: [{ ...good, title: "x".repeat(201) }] }, RangeError],
		[{ posts: [{ ...good, date: "16/12/2026" }] }, RangeError],
		[{ posts: [{ ...good, date: "2026-02-30" }] }, RangeError],
		[{ posts: [{ ...good, date: "2026-13-01" }] }, RangeError],
		[{ posts: [{ ...good, paragraphs: [] }] }, TypeError],
		[{ posts: [{ ...good, paragraphs: "p" }] }, TypeError],
		[{ posts: [{ ...good, paragraphs: ["ok", ""] }] }, RangeError],
		[{ posts: [{ ...good, paragraphs: ["x".repeat(20001)] }] }, RangeError]
	];
	for (const [payload, errorType] of bad) {
		assert.throws(() => vault.validatePayload(payload), errorType, JSON.stringify(payload).slice(0, 60));
	}
	assert.equal(vault.validatePayload({ posts: [good] }).posts[0].title, "T");
	assert.equal(vault.validatePayload({ posts: [{ ...good, date: "2028-02-29" }] }).posts[0].date, "2028-02-29");
});

test("validatePayload drops unknown fields, so only plain text reaches the page", () => {
	const result = vault.validatePayload({ posts: [{ title: "T", date: "2026-12-16", paragraphs: ["p"], html: "<script>" }], extra: 1 });
	assert.deepEqual(Object.keys(result), ["posts"]);
	assert.deepEqual(Object.keys(result.posts[0]), ["title", "date", "paragraphs"]);
});

test("parseVault refuses broken or unexpected files", async () => {
	const sealed = JSON.parse(JSON.stringify(await vault.encryptPayload(sample, PASSWORD, FAST)));
	const cases = [
		[null, TypeError],
		[{ ...sealed, format: "other" }, RangeError],
		[{ ...sealed, version: 2 }, RangeError],
		[{ ...sealed, kdf: null }, TypeError],
		[{ ...sealed, kdf: { ...sealed.kdf, hash: "SHA-1" } }, RangeError],
		[{ ...sealed, kdf: { ...sealed.kdf, iterations: 1000 } }, RangeError],
		[{ ...sealed, kdf: { ...sealed.kdf, iterations: "600000" } }, RangeError],
		[{ ...sealed, kdf: { ...sealed.kdf, salt: "not base64!" } }, TypeError],
		[{ ...sealed, kdf: { ...sealed.kdf, salt: vault.bytesToBase64(new Uint8Array(8)) } }, RangeError],
		[{ ...sealed, cipher: { ...sealed.cipher, name: "AES-CBC" } }, RangeError],
		[{ ...sealed, cipher: { ...sealed.cipher, iv: vault.bytesToBase64(new Uint8Array(16)) } }, RangeError],
		[{ ...sealed, data: vault.bytesToBase64(new Uint8Array(16)) }, RangeError]
	];
	for (const [file, errorType] of cases) {
		assert.throws(() => vault.parseVault(file), errorType);
	}
});

test("decryptVault needs a real SubtleCrypto object", async () => {
	const sealed = await vault.encryptPayload(sample, PASSWORD, FAST);
	await assert.rejects(vault.decryptVault(sealed, PASSWORD, {}), TypeError);
	await assert.rejects(vault.decryptVault(sealed, PASSWORD, null), TypeError);
});

/* ---------- Base64 ---------- */

test("Base64 round trip for every byte value and empty input", () => {
	const all = Uint8Array.from({ length: 256 }, (_, i) => i);
	assert.deepEqual(vault.base64ToBytes(vault.bytesToBase64(all)), all);
	assert.equal(vault.bytesToBase64(new Uint8Array(0)), "");
	assert.deepEqual(vault.base64ToBytes(""), new Uint8Array(0));
	assert.throws(() => vault.bytesToBase64([1, 2]), TypeError);
	assert.throws(() => vault.base64ToBytes("abc"), TypeError);
	assert.throws(() => vault.base64ToBytes("ab-_"), TypeError);
	assert.throws(() => vault.base64ToBytes(null), TypeError);
});

/* ---------- the published file ---------- */

test("the published encrypted file is valid and holds no plain text", () => {
	const file = path.join(__dirname, "..", "blog", "private", "posts.enc.json");
	const sealed = JSON.parse(fs.readFileSync(file, "utf8"));
	const parts = vault.parseVault(sealed);
	assert.equal(parts.iterations, 600000);
	assert.ok(!fs.readFileSync(file, "utf8").includes("Welcome"));
});
