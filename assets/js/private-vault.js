/*
 * private-vault.js — encrypts and decrypts the private blog posts.
 *
 * Why encryption: the site is static and its repository is public, so a page
 * that only "checks" a password in JavaScript would hide nothing; anyone could
 * read the posts in the source. Instead the posts are stored encrypted, and the
 * visitor's own browser decrypts them with the password. The password is never
 * stored in the site and never sent over the network.
 *
 * Method (all built into browsers and Node.js through the Web Crypto API):
 *   - key: PBKDF2 with SHA-256 and 600,000 iterations, the OWASP recommendation
 *     (https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html),
 *     with a random 16-byte salt;
 *   - cipher: AES-GCM with a 256-bit key and a random 12-byte IV (initialization
 *     vector). GCM also detects a wrong password or any change to the file.
 *
 * An attachment can instead be "locked": encrypted with a key made from a second
 * password (PBKDF2, as for the posts). Its key is then NOT in the posts, so the
 * page password alone cannot open it; the visitor types the second password to download.
 *
 * Attachments (for example a slide deck to download) are stored as separate
 * encrypted files. Each file has its own random 256-bit AES-GCM key, and that key
 * is kept only inside the password-encrypted posts. So the file can be opened
 * only after the posts are unlocked, and the password itself is not kept in memory.
 *
 * No DOM access here. Works in the browser (window.PrivateVault) and in Node.js
 * (module.exports), so the same code encrypts (tools/encrypt-private-blog.js),
 * decrypts (blog/private.html) and is unit tested (tests/private-vault.test.js).
 */
(function (root, factory) {
	"use strict";
	const api = factory();
	if (typeof module === "object" && module !== null && module.exports) {
		module.exports = api;
	} else {
		root.PrivateVault = api;
	}
}(typeof self !== "undefined" ? self : this, function () {
	"use strict";

	const FORMAT = "amnuay-private-blog";
	const FORMAT_VERSION = 1;
	const FILE_FORMAT = "amnuay-private-file";
	const FILE_FORMAT_VERSION = 1;
	/** A file locked with its own password (not with a key kept in the posts). */
	const LOCKED_FILE_FORMAT = "amnuay-private-locked-file";
	const LOCKED_FILE_FORMAT_VERSION = 1;
	const FILE_KEY_BYTES = 32;
	const MAX_FILE_BYTES = 25 * 1024 * 1024;
	const DEFAULT_ITERATIONS = 600000;
	const MIN_ITERATIONS = 100000;
	const MAX_ITERATIONS = 10000000;
	const SALT_BYTES = 16;
	const IV_BYTES = 12;
	const MIN_PASSWORD_LENGTH = 8;
	const LIMITS = Object.freeze({
		title: 200, paragraph: 20000, paragraphs: 500, posts: 500,
		blocks: 500, listItems: 200, tableColumns: 12, tableRows: 200, cell: 2000,
		links: 200, attachments: 20, fileName: 120, alt: 2000
	});
	const BLOCK_TYPES = Object.freeze(["heading", "paragraph", "list", "table", "links", "image", "details"]);
	/** Picture types a post may show; each picture is an encrypted file like an attachment. */
	const IMAGE_MEDIA_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
	const MAX_IMAGE_SIDE = 10000;
	/** Attachment files live next to the posts, in private/files/, with a plain safe name. */
	const ATTACHMENT_PATH_PATTERN = /^files\/[a-z0-9][a-z0-9-]{0,100}\.enc\.json$/;
	/** Download names: letters, digits, space, dot, dash, underscore, en dash; no folders. */
	const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._\u2013-]*\.[A-Za-z0-9]{1,8}$/;
	const MEDIA_TYPE_PATTERN = /^[a-z]+\/[a-z0-9.+-]+$/;

	/** Thrown when the password is wrong or the encrypted file was changed. */
	class WrongPasswordError extends Error {
		constructor() {
			super("The password is not right, or the encrypted file was changed.");
			this.name = "WrongPasswordError";
		}
	}

	/** Thrown when an attachment file does not match its key or was changed. */
	class DamagedFileError extends Error {
		constructor() {
			super("The file could not be opened: it was changed or does not match its post.");
			this.name = "DamagedFileError";
		}
	}

	/* ---------- small checks ---------- */

	function requireObject(value, name) {
		if (value === null || typeof value !== "object" || Array.isArray(value)) {
			throw new TypeError(`${name} must be an object`);
		}
	}

	function requireString(value, name, maxLength) {
		if (typeof value !== "string") {
			throw new TypeError(`${name} must be a string`);
		}
		if (value.trim() === "") {
			throw new RangeError(`${name} must not be empty`);
		}
		if (value.length > maxLength) {
			throw new RangeError(`${name} must be at most ${maxLength} characters`);
		}
	}

	/** Like requireString, but an empty string is allowed (an empty table cell). */
	function requireText(value, name, maxLength) {
		if (typeof value !== "string") {
			throw new TypeError(`${name} must be a string`);
		}
		if (value.length > maxLength) {
			throw new RangeError(`${name} must be at most ${maxLength} characters`);
		}
	}

	function requireArray(value, name, minLength, maxLength) {
		if (!Array.isArray(value)) {
			throw new TypeError(`${name} must be an array`);
		}
		if (value.length < minLength) {
			throw new RangeError(`${name} must have at least ${minLength} item(s)`);
		}
		if (value.length > maxLength) {
			throw new RangeError(`${name} must have at most ${maxLength} items`);
		}
	}

	/** Only https:// links to a real host are allowed, so no "javascript:" or data links reach the page. */
	function requireHttpsUrl(value, name) {
		requireString(value, name, 2000);
		let url;
		try {
			url = new URL(value);
		} catch (error) {
			throw new RangeError(`${name} must be a full https:// link`);
		}
		if (url.protocol !== "https:" || url.hostname === "" || url.username !== "" || url.password !== "") {
			throw new RangeError(`${name} must be a full https:// link without a user name`);
		}
	}

	function requireSubtle(subtle) {
		if (subtle === null || typeof subtle !== "object" || typeof subtle.decrypt !== "function") {
			throw new TypeError("subtle must be a Web Crypto SubtleCrypto object");
		}
	}

	/* ---------- Base64 (standard alphabet, with padding) ---------- */

	const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

	/** @param {Uint8Array} bytes @returns {string} */
	function bytesToBase64(bytes) {
		if (!(bytes instanceof Uint8Array)) {
			throw new TypeError("bytes must be a Uint8Array");
		}
		// Build the text in chunks: one character per byte, without a huge argument list.
		const CHUNK = 0x8000;
		const parts = [];
		for (let start = 0; start < bytes.length; start += CHUNK) {
			parts.push(String.fromCharCode.apply(null, bytes.subarray(start, start + CHUNK)));
		}
		return btoa(parts.join(""));
	}

	/** @param {string} text @returns {Uint8Array} */
	function base64ToBytes(text) {
		if (typeof text !== "string" || !BASE64_PATTERN.test(text)) {
			throw new TypeError("value must be standard Base64 text");
		}
		const binary = atob(text);
		return Uint8Array.from(binary, (char) => char.charCodeAt(0));
	}

	/* ---------- content ---------- */

	/** An encrypted file's served path, "files/name.enc.json" (no folders, no outside links). */
	function requireFilePath(value, name) {
		if (typeof value !== "string" || !ATTACHMENT_PATH_PATTERN.test(value)) {
			throw new RangeError(`${name} must look like "files/name.enc.json"`);
		}
	}

	/** A Base64 AES key of FILE_KEY_BYTES bytes. */
	function requireFileKey(value, name) {
		const key = base64ToBytes(value);
		if (key.length !== FILE_KEY_BYTES) {
			throw new RangeError(`${name} must be ${FILE_KEY_BYTES} bytes`);
		}
	}

	/** A picture: an encrypted image file, with alt text for screen readers (WCAG 1.1.1). */
	function validateImageBlock(block, name) {
		requireFilePath(block.path, `${name}.path`);
		if (!IMAGE_MEDIA_TYPES.includes(block.mediaType)) {
			throw new RangeError(`${name}.mediaType must be one of: ${IMAGE_MEDIA_TYPES.join(", ")}`);
		}
		requireFileKey(block.key, `${name}.key`);
		requireString(block.alt, `${name}.alt`, LIMITS.alt);
		requireText(block.caption === undefined ? "" : block.caption, `${name}.caption`, LIMITS.title);
		for (const side of ["width", "height"]) {
			if (!Number.isInteger(block[side]) || block[side] < 1 || block[side] > MAX_IMAGE_SIDE) {
				throw new RangeError(`${name}.${side} must be a whole number from 1 to ${MAX_IMAGE_SIDE}`);
			}
		}
		return Object.freeze({
			type: "image", path: block.path, mediaType: block.mediaType, key: block.key,
			alt: block.alt, caption: block.caption === undefined ? "" : block.caption,
			width: block.width, height: block.height
		});
	}

	/** Check one content block and return a frozen copy with only the known fields. */
	function validateBlock(block, name, insideDetails) {
		requireObject(block, name);
		if (!BLOCK_TYPES.includes(block.type)) {
			throw new RangeError(`${name}.type must be one of: ${BLOCK_TYPES.join(", ")}`);
		}
		if (block.type === "heading" || block.type === "paragraph") {
			requireString(block.text, `${name}.text`, block.type === "heading" ? LIMITS.title : LIMITS.paragraph);
			return Object.freeze({ type: block.type, text: block.text });
		}
		if (block.type === "list") {
			requireArray(block.items, `${name}.items`, 1, LIMITS.listItems);
			block.items.forEach((text, i) => requireString(text, `${name}.items[${i}]`, LIMITS.paragraph));
			return Object.freeze({ type: "list", items: Object.freeze([...block.items]) });
		}
		if (block.type === "image") {
			return validateImageBlock(block, name);
		}
		if (block.type === "details") {
			// A section the reader can open and close; one level only, so no "details" inside.
			if (insideDetails) {
				throw new RangeError(`${name}: a "details" block cannot hold another "details" block`);
			}
			requireString(block.summary, `${name}.summary`, LIMITS.title);
			requireArray(block.blocks, `${name}.blocks`, 1, LIMITS.blocks);
			return Object.freeze({
				type: "details", summary: block.summary,
				blocks: Object.freeze(block.blocks.map((inner, i) => validateBlock(inner, `${name}.blocks[${i}]`, true)))
			});
		}
		if (block.type === "table") {
			requireString(block.caption, `${name}.caption`, LIMITS.title);
			requireArray(block.columns, `${name}.columns`, 1, LIMITS.tableColumns);
			block.columns.forEach((text, i) => requireText(text, `${name}.columns[${i}]`, LIMITS.cell));
			requireArray(block.rows, `${name}.rows`, 1, LIMITS.tableRows);
			const rows = block.rows.map((row, r) => {
				requireArray(row, `${name}.rows[${r}]`, block.columns.length, block.columns.length);
				row.forEach((text, c) => requireText(text, `${name}.rows[${r}][${c}]`, LIMITS.cell));
				return Object.freeze([...row]);
			});
			return Object.freeze({
				type: "table", caption: block.caption,
				columns: Object.freeze([...block.columns]), rows: Object.freeze(rows)
			});
		}
		// "links": a list of outside sources.
		requireArray(block.items, `${name}.items`, 1, LIMITS.links);
		const items = block.items.map((link, i) => {
			const itemName = `${name}.items[${i}]`;
			requireObject(link, itemName);
			requireString(link.text, `${itemName}.text`, LIMITS.cell);
			requireHttpsUrl(link.href, `${itemName}.href`);
			return Object.freeze({ text: link.text, href: link.href });
		});
		return Object.freeze({ type: "links", items: Object.freeze(items) });
	}

	/** Check one attachment entry (a file to download) and return a frozen copy. */
	function validateAttachment(attachment, name) {
		requireObject(attachment, name);
		requireString(attachment.label, `${name}.label`, LIMITS.title);
		requireFilePath(attachment.path, `${name}.path`);
		if (typeof attachment.fileName !== "string" || attachment.fileName.length > LIMITS.fileName
			|| !FILE_NAME_PATTERN.test(attachment.fileName)) {
			throw new RangeError(`${name}.fileName must be a plain file name with an extension`);
		}
		if (typeof attachment.mediaType !== "string" || !MEDIA_TYPE_PATTERN.test(attachment.mediaType)) {
			throw new RangeError(`${name}.mediaType must be a media type such as application/pdf`);
		}
		if (!Number.isInteger(attachment.bytes) || attachment.bytes < 1 || attachment.bytes > MAX_FILE_BYTES) {
			throw new RangeError(`${name}.bytes must be a whole number from 1 to ${MAX_FILE_BYTES}`);
		}
		const common = {
			label: attachment.label, path: attachment.path, fileName: attachment.fileName,
			mediaType: attachment.mediaType, bytes: attachment.bytes
		};
		// Exactly one way to open the file: a key kept here, or a second password the visitor types.
		if (attachment.locked !== undefined) {
			if (attachment.locked !== true) {
				throw new TypeError(`${name}.locked must be true when present`);
			}
			if (attachment.key !== undefined) {
				throw new RangeError(`${name} must not hold a key when it is locked with its own password`);
			}
			return Object.freeze({ ...common, locked: true });
		}
		requireFileKey(attachment.key, `${name}.key`);
		return Object.freeze({ ...common, key: attachment.key });
	}

	/**
	 * Check the private posts and return a frozen copy.
	 * Shape: { posts: [{ title, date: "YYYY-MM-DD", paragraphs?: [string, …],
	 *                    blocks?: [block, …], attachments?: [attachment, …] }, …] }
	 * Blocks: heading, paragraph, list, table, links (https only), image (an
	 * encrypted picture with alt text) and details (a section that opens and closes).
	 * A post needs paragraphs, blocks or both. Blocks are headings, paragraphs,
	 * lists, tables and https links. Everything is plain text (no HTML), so the
	 * page can show it safely with textContent. Unknown fields are dropped.
	 */
	function validatePayload(payload) {
		requireObject(payload, "payload");
		if (!Array.isArray(payload.posts)) {
			throw new TypeError("payload.posts must be an array");
		}
		if (payload.posts.length > LIMITS.posts) {
			throw new RangeError(`at most ${LIMITS.posts} posts`);
		}
		const posts = payload.posts.map((post, index) => {
			const name = `posts[${index}]`;
			requireObject(post, name);
			requireString(post.title, `${name}.title`, LIMITS.title);
			if (typeof post.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(post.date)
				|| Number.isNaN(Date.parse(`${post.date}T00:00:00Z`))
				|| new Date(`${post.date}T00:00:00Z`).toISOString().slice(0, 10) !== post.date) {
				throw new RangeError(`${name}.date must be a real date written YYYY-MM-DD`);
			}
			if (post.paragraphs === undefined && post.blocks === undefined) {
				throw new TypeError(`${name} needs paragraphs or blocks`);
			}
			const result = { title: post.title, date: post.date };
			if (post.paragraphs !== undefined) {
				if (!Array.isArray(post.paragraphs) || post.paragraphs.length === 0) {
					throw new TypeError(`${name}.paragraphs must be a non-empty array`);
				}
				if (post.paragraphs.length > LIMITS.paragraphs) {
					throw new RangeError(`${name} has more than ${LIMITS.paragraphs} paragraphs`);
				}
				post.paragraphs.forEach((text, p) => requireString(text, `${name}.paragraphs[${p}]`, LIMITS.paragraph));
				result.paragraphs = Object.freeze([...post.paragraphs]);
			}
			if (post.blocks !== undefined) {
				requireArray(post.blocks, `${name}.blocks`, 1, LIMITS.blocks);
				result.blocks = Object.freeze(post.blocks.map((block, b) => validateBlock(block, `${name}.blocks[${b}]`, false)));
			}
			if (post.attachments !== undefined) {
				requireArray(post.attachments, `${name}.attachments`, 1, LIMITS.attachments);
				result.attachments = Object.freeze(post.attachments.map((item, a) => validateAttachment(item, `${name}.attachments[${a}]`)));
			}
			return Object.freeze(result);
		});
		return Object.freeze({ posts: Object.freeze(posts) });
	}

	/* ---------- the encrypted file ---------- */

	/** Check the encrypted file's fields and return a frozen copy. */
	function parseVault(vault) {
		requireObject(vault, "vault");
		if (vault.format !== FORMAT || vault.version !== FORMAT_VERSION) {
			throw new RangeError(`vault must be format "${FORMAT}" version ${FORMAT_VERSION}`);
		}
		return parsePasswordSealed(vault, "vault");
	}

	/** Check the kdf, cipher and data fields shared by every password-encrypted file. */
	function parsePasswordSealed(sealed, name) {
		requireObject(sealed.kdf, `${name}.kdf`);
		requireObject(sealed.cipher, `${name}.cipher`);
		if (sealed.kdf.name !== "PBKDF2" || sealed.kdf.hash !== "SHA-256") {
			throw new RangeError(`${name}.kdf must be PBKDF2 with SHA-256`);
		}
		const iterations = sealed.kdf.iterations;
		if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
			throw new RangeError(`${name}.kdf.iterations must be a whole number from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`);
		}
		if (sealed.cipher.name !== "AES-GCM") {
			throw new RangeError(`${name}.cipher must be AES-GCM`);
		}
		const salt = base64ToBytes(sealed.kdf.salt);
		const iv = base64ToBytes(sealed.cipher.iv);
		const data = base64ToBytes(sealed.data);
		if (salt.length !== SALT_BYTES) {
			throw new RangeError(`${name}.kdf.salt must be ${SALT_BYTES} bytes`);
		}
		if (iv.length !== IV_BYTES) {
			throw new RangeError(`${name}.cipher.iv must be ${IV_BYTES} bytes`);
		}
		if (data.length <= 16) {
			throw new RangeError(`${name}.data is too short to hold any content`);
		}
		return Object.freeze({ iterations, salt, iv, data });
	}

	/** Turn the password into an AES-GCM key (slow on purpose, to make guessing expensive). */
	async function deriveKey(password, salt, iterations, subtle) {
		requireSubtle(subtle);
		if (typeof password !== "string" || password.length === 0) {
			throw new TypeError("password must be a non-empty string");
		}
		const material = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
		return subtle.deriveKey(
			{ name: "PBKDF2", hash: "SHA-256", salt, iterations },
			material,
			{ name: "AES-GCM", length: 256 },
			false,
			["encrypt", "decrypt"]
		);
	}

	/**
	 * Encrypt the private posts.
	 * @param {object} payload see validatePayload.
	 * @param {string} password at least 8 characters.
	 * @param {{subtle: SubtleCrypto, randomBytes: (n: number) => Uint8Array, iterations?: number}} tools
	 * @returns {Promise<Readonly<object>>} the encrypted file's contents, ready for JSON.stringify.
	 */
	async function encryptPayload(payload, password, tools) {
		requireObject(tools, "tools");
		requireSubtle(tools.subtle);
		if (typeof tools.randomBytes !== "function") {
			throw new TypeError("tools.randomBytes must be a function");
		}
		if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
			throw new RangeError(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
		}
		const iterations = tools.iterations === undefined ? DEFAULT_ITERATIONS : tools.iterations;
		if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
			throw new RangeError(`iterations must be a whole number from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`);
		}
		const content = validatePayload(payload);
		const salt = tools.randomBytes(SALT_BYTES);
		const iv = tools.randomBytes(IV_BYTES);
		if (!(salt instanceof Uint8Array) || salt.length !== SALT_BYTES || !(iv instanceof Uint8Array) || iv.length !== IV_BYTES) {
			throw new TypeError("tools.randomBytes must return a Uint8Array of the asked length");
		}
		const key = await deriveKey(password, salt, iterations, tools.subtle);
		const plain = new TextEncoder().encode(JSON.stringify(content));
		const sealed = new Uint8Array(await tools.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
		return Object.freeze({
			format: FORMAT,
			version: FORMAT_VERSION,
			kdf: Object.freeze({ name: "PBKDF2", hash: "SHA-256", iterations, salt: bytesToBase64(salt) }),
			cipher: Object.freeze({ name: "AES-GCM", iv: bytesToBase64(iv) }),
			data: bytesToBase64(sealed)
		});
	}

	/**
	 * Decrypt the private posts.
	 * @throws {WrongPasswordError} when the password is wrong or the file was changed.
	 * @throws {TypeError|RangeError} when the file is not a valid vault.
	 */
	async function decryptVault(vault, password, subtle) {
		const parts = parseVault(vault);
		const key = await deriveKey(password, parts.salt, parts.iterations, subtle);
		let plain;
		try {
			plain = await subtle.decrypt({ name: "AES-GCM", iv: parts.iv }, key, parts.data);
		} catch (error) {
			// AES-GCM refuses to decrypt when the key (password) is wrong or the data was changed.
			if (error && error.name === "OperationError") {
				throw new WrongPasswordError();
			}
			throw error;
		}
		return validatePayload(JSON.parse(new TextDecoder().decode(plain)));
	}

	/* ---------- attachment files ---------- */

	/** Turn a Base64 file key into an AES-GCM key. */
	async function importFileKey(keyBase64, subtle) {
		requireSubtle(subtle);
		const raw = base64ToBytes(keyBase64);
		if (raw.length !== FILE_KEY_BYTES) {
			throw new RangeError(`file key must be ${FILE_KEY_BYTES} bytes`);
		}
		return subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
	}

	/**
	 * Encrypt a file (for example a slide deck) with a new random key.
	 * @param {Uint8Array} bytes the file's contents, 1 byte to 25 MiB.
	 * @param {{subtle: SubtleCrypto, randomBytes: (n: number) => Uint8Array}} tools
	 * @returns {Promise<Readonly<{sealed: object, key: string}>>} the encrypted file and its
	 *   Base64 key. The key must go ONLY into the password-encrypted posts.
	 */
	async function encryptFile(bytes, tools) {
		if (!(bytes instanceof Uint8Array)) {
			throw new TypeError("bytes must be a Uint8Array");
		}
		if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) {
			throw new RangeError(`file must be 1 to ${MAX_FILE_BYTES} bytes`);
		}
		requireObject(tools, "tools");
		requireSubtle(tools.subtle);
		if (typeof tools.randomBytes !== "function") {
			throw new TypeError("tools.randomBytes must be a function");
		}
		const rawKey = tools.randomBytes(FILE_KEY_BYTES);
		const iv = tools.randomBytes(IV_BYTES);
		if (!(rawKey instanceof Uint8Array) || rawKey.length !== FILE_KEY_BYTES || !(iv instanceof Uint8Array) || iv.length !== IV_BYTES) {
			throw new TypeError("tools.randomBytes must return a Uint8Array of the asked length");
		}
		const key = bytesToBase64(rawKey);
		const cryptoKey = await importFileKey(key, tools.subtle);
		const sealed = new Uint8Array(await tools.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, bytes));
		return Object.freeze({
			sealed: Object.freeze({
				format: FILE_FORMAT,
				version: FILE_FORMAT_VERSION,
				cipher: Object.freeze({ name: "AES-GCM", iv: bytesToBase64(iv) }),
				data: bytesToBase64(sealed)
			}),
			key
		});
	}

	/** Check an encrypted attachment file's fields and return a frozen copy. */
	function parseFileVault(file) {
		requireObject(file, "file");
		if (file.format !== FILE_FORMAT || file.version !== FILE_FORMAT_VERSION) {
			throw new RangeError(`file must be format "${FILE_FORMAT}" version ${FILE_FORMAT_VERSION}`);
		}
		requireObject(file.cipher, "file.cipher");
		if (file.cipher.name !== "AES-GCM") {
			throw new RangeError("file.cipher must be AES-GCM");
		}
		const iv = base64ToBytes(file.cipher.iv);
		const data = base64ToBytes(file.data);
		if (iv.length !== IV_BYTES) {
			throw new RangeError(`file.cipher.iv must be ${IV_BYTES} bytes`);
		}
		if (data.length <= 16) {
			throw new RangeError("file.data is too short to hold any content");
		}
		return Object.freeze({ iv, data });
	}

	/**
	 * Decrypt an attachment file with the key from its post.
	 * @returns {Promise<Uint8Array>} the original file's bytes.
	 * @throws {DamagedFileError} when the key does not match or the file was changed.
	 */
	async function decryptFile(file, keyBase64, subtle) {
		const parts = parseFileVault(file);
		const key = await importFileKey(keyBase64, subtle);
		try {
			return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: parts.iv }, key, parts.data));
		} catch (error) {
			if (error && error.name === "OperationError") {
				throw new DamagedFileError();
			}
			throw error;
		}
	}

	/* ---------- files locked with their own password ---------- */

	/** Check the tools and password rules shared by the two password encryptions. */
	function requirePasswordTools(password, tools) {
		requireObject(tools, "tools");
		requireSubtle(tools.subtle);
		if (typeof tools.randomBytes !== "function") {
			throw new TypeError("tools.randomBytes must be a function");
		}
		if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
			throw new RangeError(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
		}
		const iterations = tools.iterations === undefined ? DEFAULT_ITERATIONS : tools.iterations;
		if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
			throw new RangeError(`iterations must be a whole number from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`);
		}
		return iterations;
	}

	/**
	 * Encrypt a file with its own password, so it opens only when the visitor types it.
	 * @param {Uint8Array} bytes the file's contents, 1 byte to 25 MiB.
	 * @param {string} password at least 8 characters.
	 * @param {{subtle: SubtleCrypto, randomBytes: (n: number) => Uint8Array, iterations?: number}} tools
	 * @returns {Promise<Readonly<object>>} the locked file, ready for JSON.stringify.
	 */
	async function encryptFileWithPassword(bytes, password, tools) {
		if (!(bytes instanceof Uint8Array)) {
			throw new TypeError("bytes must be a Uint8Array");
		}
		if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) {
			throw new RangeError(`file must be 1 to ${MAX_FILE_BYTES} bytes`);
		}
		const iterations = requirePasswordTools(password, tools);
		const salt = tools.randomBytes(SALT_BYTES);
		const iv = tools.randomBytes(IV_BYTES);
		if (!(salt instanceof Uint8Array) || salt.length !== SALT_BYTES || !(iv instanceof Uint8Array) || iv.length !== IV_BYTES) {
			throw new TypeError("tools.randomBytes must return a Uint8Array of the asked length");
		}
		const key = await deriveKey(password, salt, iterations, tools.subtle);
		const sealed = new Uint8Array(await tools.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
		return Object.freeze({
			format: LOCKED_FILE_FORMAT,
			version: LOCKED_FILE_FORMAT_VERSION,
			kdf: Object.freeze({ name: "PBKDF2", hash: "SHA-256", iterations, salt: bytesToBase64(salt) }),
			cipher: Object.freeze({ name: "AES-GCM", iv: bytesToBase64(iv) }),
			data: bytesToBase64(sealed)
		});
	}

	/** Check a locked file's fields and return a frozen copy. */
	function parseLockedFile(file) {
		requireObject(file, "file");
		if (file.format !== LOCKED_FILE_FORMAT || file.version !== LOCKED_FILE_FORMAT_VERSION) {
			throw new RangeError(`file must be format "${LOCKED_FILE_FORMAT}" version ${LOCKED_FILE_FORMAT_VERSION}`);
		}
		return parsePasswordSealed(file, "file");
	}

	/**
	 * Open a locked file with its password.
	 * @returns {Promise<Uint8Array>} the original file's bytes.
	 * @throws {WrongPasswordError} when the password is wrong or the file was changed.
	 */
	async function decryptFileWithPassword(file, password, subtle) {
		const parts = parseLockedFile(file);
		const key = await deriveKey(password, parts.salt, parts.iterations, subtle);
		try {
			return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: parts.iv }, key, parts.data));
		} catch (error) {
			if (error && error.name === "OperationError") {
				throw new WrongPasswordError();
			}
			throw error;
		}
	}

	return Object.freeze({
		LOCKED_FILE_FORMAT, LOCKED_FILE_FORMAT_VERSION, encryptFileWithPassword, parseLockedFile, decryptFileWithPassword,
		FILE_FORMAT, FILE_FORMAT_VERSION, MAX_FILE_BYTES, IMAGE_MEDIA_TYPES, DamagedFileError,
		encryptFile, parseFileVault, decryptFile,
		FORMAT, FORMAT_VERSION, DEFAULT_ITERATIONS, MIN_PASSWORD_LENGTH, LIMITS,
		WrongPasswordError, bytesToBase64, base64ToBytes, validatePayload, parseVault,
		deriveKey, encryptPayload, decryptVault
	});
}));
