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
	const DEFAULT_ITERATIONS = 600000;
	const MIN_ITERATIONS = 100000;
	const MAX_ITERATIONS = 10000000;
	const SALT_BYTES = 16;
	const IV_BYTES = 12;
	const MIN_PASSWORD_LENGTH = 8;
	const LIMITS = Object.freeze({ title: 200, paragraph: 20000, paragraphs: 500, posts: 500 });

	/** Thrown when the password is wrong or the encrypted file was changed. */
	class WrongPasswordError extends Error {
		constructor() {
			super("The password is not right, or the encrypted file was changed.");
			this.name = "WrongPasswordError";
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
		let binary = "";
		for (const byte of bytes) {
			binary += String.fromCharCode(byte);
		}
		return btoa(binary);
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

	/**
	 * Check the private posts and return a frozen copy.
	 * Shape: { posts: [{ title, date: "YYYY-MM-DD", paragraphs: [string, …] }, …] }
	 * Posts are plain text (no HTML), so the page can show them safely with textContent.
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
			if (!Array.isArray(post.paragraphs) || post.paragraphs.length === 0) {
				throw new TypeError(`${name}.paragraphs must be a non-empty array`);
			}
			if (post.paragraphs.length > LIMITS.paragraphs) {
				throw new RangeError(`${name} has more than ${LIMITS.paragraphs} paragraphs`);
			}
			post.paragraphs.forEach((text, p) => requireString(text, `${name}.paragraphs[${p}]`, LIMITS.paragraph));
			return Object.freeze({ title: post.title, date: post.date, paragraphs: Object.freeze([...post.paragraphs]) });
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
		requireObject(vault.kdf, "vault.kdf");
		requireObject(vault.cipher, "vault.cipher");
		if (vault.kdf.name !== "PBKDF2" || vault.kdf.hash !== "SHA-256") {
			throw new RangeError("vault.kdf must be PBKDF2 with SHA-256");
		}
		const iterations = vault.kdf.iterations;
		if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
			throw new RangeError(`vault.kdf.iterations must be a whole number from ${MIN_ITERATIONS} to ${MAX_ITERATIONS}`);
		}
		if (vault.cipher.name !== "AES-GCM") {
			throw new RangeError("vault.cipher must be AES-GCM");
		}
		const salt = base64ToBytes(vault.kdf.salt);
		const iv = base64ToBytes(vault.cipher.iv);
		const data = base64ToBytes(vault.data);
		if (salt.length !== SALT_BYTES) {
			throw new RangeError(`vault.kdf.salt must be ${SALT_BYTES} bytes`);
		}
		if (iv.length !== IV_BYTES) {
			throw new RangeError(`vault.cipher.iv must be ${IV_BYTES} bytes`);
		}
		if (data.length <= 16) {
			throw new RangeError("vault.data is too short to hold any content");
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

	return Object.freeze({
		FORMAT, FORMAT_VERSION, DEFAULT_ITERATIONS, MIN_PASSWORD_LENGTH, LIMITS,
		WrongPasswordError, bytesToBase64, base64ToBytes, validatePayload, parseVault,
		deriveKey, encryptPayload, decryptVault
	});
}));
