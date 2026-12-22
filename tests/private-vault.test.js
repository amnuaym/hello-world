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

/* ---------- richer posts: headings, lists, tables, links, attachments ---------- */

const FILE_TOOLS = Object.freeze({ subtle, randomBytes });
const KEY = vault.bytesToBase64(new Uint8Array(32).fill(7));
const attachment = Object.freeze({
	label: "the slides", path: "files/file-1.enc.json", fileName: "Deck_2027–2030.pptx",
	mediaType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", bytes: 1234, key: KEY
});
const blockPost = Object.freeze({
	title: "Blocks", date: "2026-12-18",
	blocks: [
		{ type: "heading", text: "Part 1" },
		{ type: "paragraph", text: "Text" },
		{ type: "list", items: ["a", "b"] },
		{ type: "table", caption: "T", columns: ["A", "B"], rows: [["1", ""], ["2", "x"]] },
		{ type: "links", items: [{ text: "Source", href: "https://example.org/a?b=1&c=2" }] }
	],
	attachments: [attachment]
});

test("a post with blocks and an attachment survives encrypt and decrypt unchanged", async () => {
	const payload = { posts: [blockPost, sample.posts[0]] };
	const opened = await vault.decryptVault(await vault.encryptPayload(payload, PASSWORD, FAST), PASSWORD, subtle);
	assert.deepEqual(JSON.parse(JSON.stringify(opened)), payload);
	assert.ok(Object.isFrozen(opened.posts[0].blocks[3].rows[0]) && Object.isFrozen(opened.posts[0].attachments[0]));
});

test("a post needs paragraphs or blocks, and may have both", () => {
	assert.throws(() => vault.validatePayload({ posts: [{ title: "T", date: "2026-12-18" }] }), TypeError);
	const both = vault.validatePayload({ posts: [{ ...blockPost, paragraphs: ["intro"] }] }).posts[0];
	assert.deepEqual(Object.keys(both), ["title", "date", "paragraphs", "blocks", "attachments"]);
});

test("validatePayload refuses every kind of broken block", () => {
	const withBlock = (block) => ({ posts: [{ title: "T", date: "2026-12-18", blocks: [block] }] });
	const bad = [
		[withBlock(null), TypeError],
		[withBlock({ type: "script", text: "x" }), RangeError],
		[withBlock({ type: "heading", text: "" }), RangeError],
		[withBlock({ type: "heading", text: "x".repeat(201) }), RangeError],
		[withBlock({ type: "paragraph", text: 3 }), TypeError],
		[withBlock({ type: "list", items: [] }), RangeError],
		[withBlock({ type: "list", items: "a" }), TypeError],
		[withBlock({ type: "list", items: ["ok", " "] }), RangeError],
		[withBlock({ type: "table", caption: "", columns: ["A"], rows: [["1"]] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: [], rows: [["1"]] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: ["A", "B"], rows: [["1"]] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: ["A"], rows: [["1", "2"]] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: ["A"], rows: [] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: ["A"], rows: [[5]] }), TypeError],
		[withBlock({ type: "table", caption: "T", columns: ["A"], rows: [["x".repeat(2001)]] }), RangeError],
		[withBlock({ type: "table", caption: "T", columns: Array(13).fill("c"), rows: [Array(13).fill("")] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "x", href: "javascript:alert(1)" }] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "x", href: "http://example.org" }] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "x", href: "data:text/html,hi" }] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "x", href: "https://user:pw@example.org" }] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "x", href: "example.org" }] }), RangeError],
		[withBlock({ type: "links", items: [{ text: "", href: "https://example.org" }] }), RangeError],
		[withBlock({ type: "links", items: [null] }), TypeError],
		[{ posts: [{ title: "T", date: "2026-12-18", blocks: [] }] }, RangeError],
		[{ posts: [{ title: "T", date: "2026-12-18", blocks: "x" }] }, TypeError]
	];
	for (const [payload, errorType] of bad) {
		assert.throws(() => vault.validatePayload(payload), errorType, JSON.stringify(payload).slice(0, 90));
	}
});

test("validatePayload drops unknown fields inside blocks and attachments", () => {
	const post = vault.validatePayload({ posts: [{
		title: "T", date: "2026-12-18",
		blocks: [{ type: "paragraph", text: "p", html: "<b>" }, { type: "links", items: [{ text: "s", href: "https://a.b", onclick: "x" }] }],
		attachments: [{ ...attachment, url: "https://evil.example" }]
	}] }).posts[0];
	assert.deepEqual(Object.keys(post.blocks[0]), ["type", "text"]);
	assert.deepEqual(Object.keys(post.blocks[1].items[0]), ["text", "href"]);
	assert.deepEqual(Object.keys(post.attachments[0]), ["label", "path", "fileName", "mediaType", "bytes", "key"]);
});

test("validatePayload refuses unsafe or broken attachments", () => {
	const withAttachment = (changes) => ({ posts: [{ title: "T", date: "2026-12-18", paragraphs: ["p"], attachments: [{ ...attachment, ...changes }] }] });
	const bad = [
		[{ path: "../posts.enc.json" }, RangeError],
		[{ path: "files/../../index.html" }, RangeError],
		[{ path: "https://evil.example/x.enc.json" }, RangeError],
		[{ path: "files/UPPER.enc.json" }, RangeError],
		[{ fileName: "../secret.pptx" }, RangeError],
		[{ fileName: "folder/deck.pptx" }, RangeError],
		[{ fileName: "no-extension" }, RangeError],
		[{ fileName: `${"a".repeat(120)}.pptx` }, RangeError],
		[{ mediaType: "text/html; charset=utf-8" }, RangeError],
		[{ bytes: 0 }, RangeError],
		[{ bytes: -5 }, RangeError],
		[{ bytes: 1.5 }, RangeError],
		[{ bytes: vault.MAX_FILE_BYTES + 1 }, RangeError],
		[{ key: "short" }, TypeError],
		[{ key: vault.bytesToBase64(new Uint8Array(16)) }, RangeError],
		[{ label: "" }, RangeError]
	];
	for (const [changes, errorType] of bad) {
		assert.throws(() => vault.validatePayload(withAttachment(changes)), errorType, JSON.stringify(changes));
	}
	assert.throws(() => vault.validatePayload({ posts: [{ title: "T", date: "2026-12-18", paragraphs: ["p"], attachments: [] }] }), RangeError);
});

/* ---------- attachment files ---------- */

test("encryptFile then decryptFile gives back every byte, and keys differ each time", async () => {
	const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 31) % 256);
	const a = await vault.encryptFile(bytes, FILE_TOOLS);
	const b = await vault.encryptFile(bytes, FILE_TOOLS);
	assert.deepEqual(await vault.decryptFile(a.sealed, a.key, subtle), bytes);
	assert.notEqual(a.key, b.key);
	assert.notEqual(a.sealed.data, b.sealed.data);
	assert.ok(!JSON.stringify(a.sealed).includes(a.key), "the key must not be inside the encrypted file");
	assert.equal(vault.base64ToBytes(a.key).length, 32);
});

test("a one-byte file works, and the wrong key or a changed byte is detected", async () => {
	const { sealed, key } = await vault.encryptFile(new Uint8Array([42]), FILE_TOOLS);
	assert.deepEqual(await vault.decryptFile(sealed, key, subtle), new Uint8Array([42]));
	await assert.rejects(vault.decryptFile(sealed, KEY, subtle), vault.DamagedFileError);
	const data = vault.base64ToBytes(sealed.data);
	data[0] ^= 0x80;
	await assert.rejects(vault.decryptFile({ ...sealed, data: vault.bytesToBase64(data) }, key, subtle), vault.DamagedFileError);
});

test("encryptFile refuses empty, too large or wrong inputs", async () => {
	await assert.rejects(vault.encryptFile(new Uint8Array(0), FILE_TOOLS), RangeError);
	await assert.rejects(vault.encryptFile(new Uint8Array(vault.MAX_FILE_BYTES + 1), FILE_TOOLS), RangeError);
	await assert.rejects(vault.encryptFile([1, 2, 3], FILE_TOOLS), TypeError);
	await assert.rejects(vault.encryptFile(new Uint8Array(1), null), TypeError);
	await assert.rejects(vault.encryptFile(new Uint8Array(1), { subtle }), TypeError);
	await assert.rejects(vault.encryptFile(new Uint8Array(1), { subtle, randomBytes: () => new Uint8Array(4) }), TypeError);
});

test("parseFileVault and decryptFile refuse broken files and keys", async () => {
	const { sealed, key } = await vault.encryptFile(new Uint8Array([1, 2, 3]), FILE_TOOLS);
	const cases = [
		[null, TypeError],
		[{ ...sealed, format: "amnuay-private-blog" }, RangeError],
		[{ ...sealed, version: 2 }, RangeError],
		[{ ...sealed, cipher: null }, TypeError],
		[{ ...sealed, cipher: { ...sealed.cipher, name: "AES-CBC" } }, RangeError],
		[{ ...sealed, cipher: { ...sealed.cipher, iv: vault.bytesToBase64(new Uint8Array(16)) } }, RangeError],
		[{ ...sealed, data: vault.bytesToBase64(new Uint8Array(16)) }, RangeError],
		[{ ...sealed, data: "not base64!" }, TypeError]
	];
	for (const [file, errorType] of cases) {
		assert.throws(() => vault.parseFileVault(file), errorType);
	}
	await assert.rejects(vault.decryptFile(sealed, "short", subtle), TypeError);
	await assert.rejects(vault.decryptFile(sealed, vault.bytesToBase64(new Uint8Array(16)), subtle), RangeError);
	await assert.rejects(vault.decryptFile(sealed, key, {}), TypeError);
});

test("Base64 handles inputs larger than one internal chunk", () => {
	const big = Uint8Array.from({ length: 0x8000 * 3 + 5 }, (_, i) => i % 251);
	assert.deepEqual(vault.base64ToBytes(vault.bytesToBase64(big)), big);
});

test("published attachment files are valid encrypted files with neutral names and no plain text", () => {
	const folder = path.join(__dirname, "..", "blog", "private", "files");
	const names = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
	for (const name of names) {
		assert.match(name, /^file-\d{8}-\d+\.enc\.json$/, "file names must not reveal the topic");
		const file = JSON.parse(fs.readFileSync(path.join(folder, name), "utf8"));
		// Only the encrypted-file fields: no key, file name, title or other plain text sits next to the data.
		// A file locked with its own password also has "kdf" (salt and iteration count, no secret).
		const locked = file.format === vault.LOCKED_FILE_FORMAT;
		assert.deepEqual(Object.keys(file).sort(), locked ? ["cipher", "data", "format", "kdf", "version"] : ["cipher", "data", "format", "version"], name);
		assert.deepEqual(Object.keys(file.cipher).sort(), ["iv", "name"], name);
		const parts = locked ? vault.parseLockedFile(file) : vault.parseFileVault(file);
		if (locked) {
			assert.equal(parts.iterations, 600000, `${name} must use the full 600,000 iterations`);
		}
		// The data must not be a plain file: no ZIP/PowerPoint ("PK"), JPEG (FF D8 FF) or PNG (89 50 4E 47) start.
		// (Text searches on the Base64 are not used: random Base64 of megabytes can contain any short word.)
		const head = [...parts.data.subarray(0, 4)];
		assert.ok(!(head[0] === 0x50 && head[1] === 0x4B && head[2] === 0x03 && head[3] === 0x04), `${name} looks like a plain ZIP file`);
		assert.ok(!(head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF), `${name} looks like a plain JPEG file`);
		assert.ok(!(head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47), `${name} looks like a plain PNG file`);
	}
});

/* ---------- pictures and open-close sections ---------- */

const imageBlock = Object.freeze({
	type: "image", path: "files/file-20261219-1.enc.json", mediaType: "image/jpeg", key: KEY,
	alt: "Slide 1: title", caption: "Slide 1 of 22", width: 1920, height: 1080
});

test("image and details blocks survive encrypt and decrypt unchanged", async () => {
	const payload = { posts: [{ title: "Slides", date: "2026-12-19", blocks: [
		imageBlock,
		{ type: "details", summary: "Text version", blocks: [{ type: "heading", text: "H" }, { ...imageBlock, caption: "" }] }
	] }] };
	const opened = await vault.decryptVault(await vault.encryptPayload(payload, PASSWORD, FAST), PASSWORD, subtle);
	assert.deepEqual(JSON.parse(JSON.stringify(opened)), payload);
	assert.ok(Object.isFrozen(opened.posts[0].blocks[1].blocks));
});

test("an image without a caption gets an empty caption, and unknown fields are dropped", () => {
	const { caption, ...noCaption } = imageBlock;
	const block = vault.validatePayload({ posts: [{ title: "T", date: "2026-12-19", blocks: [{ ...noCaption, src: "https://evil.example/x.jpg" }] }] }).posts[0].blocks[0];
	assert.equal(caption, "Slide 1 of 22");
	assert.equal(block.caption, "");
	assert.deepEqual(Object.keys(block), ["type", "path", "mediaType", "key", "alt", "caption", "width", "height"]);
});

test("validatePayload refuses broken pictures and nested or empty sections", () => {
	const withBlock = (block) => ({ posts: [{ title: "T", date: "2026-12-19", blocks: [block] }] });
	const bad = [
		[{ ...imageBlock, alt: "" }, RangeError],
		[{ ...imageBlock, alt: undefined }, TypeError],
		[{ ...imageBlock, path: "https://evil.example/a.enc.json" }, RangeError],
		[{ ...imageBlock, path: "files/../posts.enc.json" }, RangeError],
		[{ ...imageBlock, mediaType: "image/svg+xml" }, RangeError],
		[{ ...imageBlock, mediaType: "text/html" }, RangeError],
		[{ ...imageBlock, key: vault.bytesToBase64(new Uint8Array(31)) }, RangeError],
		[{ ...imageBlock, width: 0 }, RangeError],
		[{ ...imageBlock, height: 10001 }, RangeError],
		[{ ...imageBlock, width: "1920" }, RangeError],
		[{ ...imageBlock, caption: 5 }, TypeError],
		[{ type: "details", summary: "", blocks: [{ type: "paragraph", text: "p" }] }, RangeError],
		[{ type: "details", summary: "S", blocks: [] }, RangeError],
		[{ type: "details", summary: "S", blocks: [{ type: "details", summary: "S2", blocks: [{ type: "paragraph", text: "p" }] }] }, RangeError],
		[{ type: "details", summary: "S", blocks: [{ type: "paragraph", text: "" }] }, RangeError]
	];
	for (const [block, errorType] of bad) {
		assert.throws(() => vault.validatePayload(withBlock(block)), errorType, JSON.stringify(block).slice(0, 90));
	}
	assert.deepEqual([...vault.IMAGE_MEDIA_TYPES], ["image/jpeg", "image/png", "image/webp"]);
});

/* ---------- files locked with their own password ---------- */

const FILE_PASSWORD = "second-password-1";

test("a locked file opens only with its own password, byte for byte", async () => {
	const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
	const sealed = await vault.encryptFileWithPassword(bytes, FILE_PASSWORD, FAST);
	assert.deepEqual(await vault.decryptFileWithPassword(sealed, FILE_PASSWORD, subtle), bytes);
	for (const guess of [PASSWORD, "second-password-2", "second-password-1 "]) {
		await assert.rejects(vault.decryptFileWithPassword(sealed, guess, subtle), vault.WrongPasswordError);
	}
	await assert.rejects(vault.decryptFileWithPassword(sealed, "", subtle), TypeError);
	assert.ok(!JSON.stringify(sealed).includes(FILE_PASSWORD));
});

test("a locked file uses 600,000 iterations by default and a fresh salt each time", async () => {
	const one = await vault.encryptFileWithPassword(new Uint8Array([1]), FILE_PASSWORD, { subtle, randomBytes });
	const two = await vault.encryptFileWithPassword(new Uint8Array([1]), FILE_PASSWORD, FAST);
	assert.equal(one.kdf.iterations, 600000);
	assert.notEqual(one.kdf.salt, two.kdf.salt);
	assert.equal(one.format, vault.LOCKED_FILE_FORMAT);
});

test("a changed byte in a locked file is detected", async () => {
	const sealed = await vault.encryptFileWithPassword(new Uint8Array([9, 8, 7]), FILE_PASSWORD, FAST);
	const data = vault.base64ToBytes(sealed.data);
	data[1] ^= 0x01;
	await assert.rejects(vault.decryptFileWithPassword({ ...sealed, data: vault.bytesToBase64(data) }, FILE_PASSWORD, subtle), vault.WrongPasswordError);
});

test("encryptFileWithPassword refuses bad inputs", async () => {
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(0), FILE_PASSWORD, FAST), RangeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(vault.MAX_FILE_BYTES + 1), FILE_PASSWORD, FAST), RangeError);
	await assert.rejects(vault.encryptFileWithPassword([1], FILE_PASSWORD, FAST), TypeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(1), "short", FAST), RangeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(1), 12345678, FAST), RangeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(1), FILE_PASSWORD, null), TypeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(1), FILE_PASSWORD, { ...FAST, iterations: 99999 }), RangeError);
	await assert.rejects(vault.encryptFileWithPassword(new Uint8Array(1), FILE_PASSWORD, { ...FAST, randomBytes: () => new Uint8Array(2) }), TypeError);
});

test("parseLockedFile refuses key-only files and broken fields; the two file kinds are not mixed up", async () => {
	const locked = JSON.parse(JSON.stringify(await vault.encryptFileWithPassword(new Uint8Array([1, 2]), FILE_PASSWORD, FAST)));
	const keyed = (await vault.encryptFile(new Uint8Array([1, 2]), FILE_TOOLS)).sealed;
	assert.throws(() => vault.parseLockedFile(keyed), RangeError);
	assert.throws(() => vault.parseFileVault(locked), RangeError);
	const cases = [
		[null, TypeError],
		[{ ...locked, version: 2 }, RangeError],
		[{ ...locked, kdf: null }, TypeError],
		[{ ...locked, kdf: { ...locked.kdf, iterations: 1000 } }, RangeError],
		[{ ...locked, kdf: { ...locked.kdf, hash: "SHA-1" } }, RangeError],
		[{ ...locked, kdf: { ...locked.kdf, salt: vault.bytesToBase64(new Uint8Array(4)) } }, RangeError],
		[{ ...locked, cipher: { ...locked.cipher, name: "AES-CBC" } }, RangeError],
		[{ ...locked, data: vault.bytesToBase64(new Uint8Array(10)) }, RangeError]
	];
	for (const [file, errorType] of cases) {
		assert.throws(() => vault.parseLockedFile(file), errorType);
	}
});

test("a locked attachment has no key, and must not have one", () => {
	const { key, ...noKey } = attachment;
	const withAttachment = (item) => ({ posts: [{ title: "T", date: "2026-12-22", paragraphs: ["p"], attachments: [item] }] });
	const result = vault.validatePayload(withAttachment({ ...noKey, locked: true })).posts[0].attachments[0];
	assert.equal(key, KEY);
	assert.deepEqual(Object.keys(result), ["label", "path", "fileName", "mediaType", "bytes", "locked"]);
	assert.equal(result.locked, true);
	assert.throws(() => vault.validatePayload(withAttachment({ ...attachment, locked: true })), RangeError);
	assert.throws(() => vault.validatePayload(withAttachment({ ...noKey, locked: "yes" })), TypeError);
	assert.throws(() => vault.validatePayload(withAttachment({ ...noKey, locked: false })), TypeError);
	assert.throws(() => vault.validatePayload(withAttachment(noKey)), TypeError);
});
