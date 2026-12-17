/*
 * contact.js — pure logic for the contact form.
 *
 * The site is static (GitHub Pages) and has no server to receive form posts,
 * so the form builds a "mailto:" link and opens the visitor's own mail app
 * with the message already filled in.
 *
 * Every function here is pure: no DOM access, no side effects, frozen results.
 * Works in the browser (window.ContactForm) and in Node.js (module.exports)
 * so it can be unit tested with the built-in "node:test" runner.
 */
(function (root, factory) {
	"use strict";
	const api = factory();
	if (typeof module === "object" && module !== null && module.exports) {
		module.exports = api;
	} else {
		root.ContactForm = api;
	}
}(typeof self !== "undefined" ? self : this, function () {
	"use strict";

	/** Limits keep the final mailto link short enough for common mail apps. */
	const LIMITS = Object.freeze({ name: 100, email: 254, subject: 150, message: 1500 });

	/** Simple, permissive address check: something@something.something, no spaces. */
	const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

	/**
	 * Check the visitor's input.
	 * @param {{name: string, email: string, subject: string, message: string}} fields
	 * @returns {Readonly<{valid: boolean, errors: Readonly<Record<string, string>>, codes: Readonly<Record<string, string>>}>}
	 *   errors holds English messages; codes holds the same problems as short codes
	 *   ("empty", "too-long" or "invalid") so the page can show them in Thai too.
	 * @throws {TypeError} when fields is not an object or a field is not a string.
	 */
	function validateContactFields(fields) {
		if (fields === null || typeof fields !== "object" || Array.isArray(fields)) {
			throw new TypeError("fields must be an object with name, email, subject and message");
		}
		for (const key of ["name", "email", "subject", "message"]) {
			if (typeof fields[key] !== "string") {
				throw new TypeError(`fields.${key} must be a string`);
			}
		}

		const name = fields.name.trim();
		const email = fields.email.trim();
		const subject = fields.subject.trim();
		const message = fields.message.trim();
		const errors = {};
		const codes = {};

		if (name === "") {
			errors.name = "Please enter your name.";
			codes.name = "empty";
		} else if (name.length > LIMITS.name) {
			errors.name = `Please keep your name under ${LIMITS.name} characters.`;
			codes.name = "too-long";
		}

		if (email === "") {
			errors.email = "Please enter your email address.";
			codes.email = "empty";
		} else if (email.length > LIMITS.email || !EMAIL_PATTERN.test(email)) {
			errors.email = "Please enter a valid email address, like name@example.com.";
			codes.email = "invalid";
		}

		if (subject === "") {
			errors.subject = "Please enter a subject.";
			codes.subject = "empty";
		} else if (subject.length > LIMITS.subject) {
			errors.subject = `Please keep the subject under ${LIMITS.subject} characters.`;
			codes.subject = "too-long";
		}

		if (message === "") {
			errors.message = "Please write a message.";
			codes.message = "empty";
		} else if (message.length > LIMITS.message) {
			errors.message = `Please keep your message under ${LIMITS.message} characters.`;
			codes.message = "too-long";
		}

		return Object.freeze({
			valid: Object.keys(errors).length === 0,
			errors: Object.freeze(errors),
			codes: Object.freeze(codes)
		});
	}

	/**
	 * Build the mailto link that opens the visitor's mail app.
	 * @param {{name: string, email: string, subject: string, message: string}} fields
	 * @param {string} recipient  the site owner's address
	 * @returns {string} a mailto: URL with subject and body filled in
	 * @throws {TypeError} for wrong argument types
	 * @throws {RangeError} when the recipient or the fields are not valid
	 */
	function buildMailtoLink(fields, recipient) {
		if (typeof recipient !== "string") {
			throw new TypeError("recipient must be a string");
		}
		const to = recipient.trim();
		if (!EMAIL_PATTERN.test(to)) {
			throw new RangeError("recipient must be a valid email address");
		}

		const check = validateContactFields(fields);
		if (!check.valid) {
			throw new RangeError("fields are not valid: " + Object.keys(check.errors).join(", "));
		}

		const name = fields.name.trim();
		const email = fields.email.trim();
		const message = fields.message.trim();

		// Line breaks are not allowed in a mail subject, so any run of spaces,
		// tabs or line breaks becomes one space.
		const subject = `[Website] ${fields.subject.trim().replace(/\s+/g, " ")}`;
		const body = `${message}\n\n--\n${name}\n${email}`;

		// encodeURIComponent keeps "&", "?", "#" and line breaks inside the
		// subject and body instead of breaking the link apart.
		return `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}` +
			`?subject=${encodeURIComponent(subject)}` +
			`&body=${encodeURIComponent(body)}`;
	}

	return Object.freeze({ LIMITS, validateContactFields, buildMailtoLink });
}));
