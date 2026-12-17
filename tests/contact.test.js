/*
 * Unit tests for assets/js/contact.js.
 * Uses only Node.js built-ins (node:test, node:assert). Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { LIMITS, validateContactFields, buildMailtoLink } =
	require(path.join(__dirname, "..", "assets", "js", "contact.js"));

const RECIPIENT = "owner@example.com";
const good = Object.freeze({ name: "Somchai", email: "somchai@example.co.th", subject: "Project idea", message: "Hello there" });

/** Split a mailto URL into its address and decoded query values. */
function parseMailto(link) {
	assert.ok(link.startsWith("mailto:"), "link must start with mailto:");
	const [address, query] = link.slice("mailto:".length).split("?");
	const params = new URLSearchParams(query.replace(/\+/g, "%2B"));
	return { address, subject: params.get("subject"), body: params.get("body"), keys: [...params.keys()] };
}

test("valid input passes validation with no errors", () => {
	const result = validateContactFields(good);
	assert.equal(result.valid, true);
	assert.deepEqual({ ...result.errors }, {});
});

test("results are frozen (immutable)", () => {
	const result = validateContactFields(good);
	assert.ok(Object.isFrozen(result));
	assert.ok(Object.isFrozen(result.errors));
	assert.ok(Object.isFrozen(LIMITS));
});

test("does not change the input object", () => {
	const input = { name: "  A  ", email: " a@b.co ", subject: " Hi ", message: " hi " };
	const copy = { ...input };
	validateContactFields(input);
	buildMailtoLink(input, RECIPIENT);
	assert.deepEqual(input, copy);
});

test("empty and whitespace-only fields are reported", () => {
	const result = validateContactFields({ name: "   ", email: "\t", subject: " \n ", message: "\n\n" });
	assert.equal(result.valid, false);
	assert.deepEqual(Object.keys(result.errors).sort(), ["email", "message", "name", "subject"]);
});

test("bad email addresses are rejected", () => {
	for (const email of ["plain", "a@b", "@example.com", "a b@example.com", "a@@b.com", "a@b .com"]) {
		const result = validateContactFields({ ...good, email });
		assert.equal(result.valid, false, `expected "${email}" to be rejected`);
		assert.ok(result.errors.email);
	}
});

test("length limits are enforced exactly at the boundary", () => {
	assert.equal(validateContactFields({ ...good, name: "n".repeat(LIMITS.name) }).valid, true);
	assert.equal(validateContactFields({ ...good, name: "n".repeat(LIMITS.name + 1) }).valid, false);
	assert.equal(validateContactFields({ ...good, subject: "s".repeat(LIMITS.subject) }).valid, true);
	assert.equal(validateContactFields({ ...good, subject: "s".repeat(LIMITS.subject + 1) }).valid, false);
	assert.equal(validateContactFields({ ...good, message: "m".repeat(LIMITS.message) }).valid, true);
	assert.equal(validateContactFields({ ...good, message: "m".repeat(LIMITS.message + 1) }).valid, false);
	const longEmail = "a".repeat(LIMITS.email) + "@example.com";
	assert.equal(validateContactFields({ ...good, email: longEmail }).valid, false);
});

test("wrong input types throw TypeError", () => {
	for (const bad of [null, undefined, 42, "text", [], true]) {
		assert.throws(() => validateContactFields(bad), TypeError);
	}
	assert.throws(() => validateContactFields({ name: 1, email: "a@b.co", subject: "s", message: "x" }), TypeError);
	assert.throws(() => validateContactFields({ name: "a", subject: "s", message: "x" }), TypeError);
	assert.throws(() => validateContactFields({ name: "a", email: "a@b.co", message: "x" }), TypeError, "subject is required");
	assert.throws(() => validateContactFields({ ...good, subject: 7 }), TypeError);
});

test("mailto link has recipient, subject and body", () => {
	const parts = parseMailto(buildMailtoLink(good, RECIPIENT));
	assert.equal(parts.address, RECIPIENT);
	assert.equal(parts.subject, "[Website] Project idea");
	assert.equal(parts.body, "Hello there\n\n--\nSomchai\nsomchai@example.co.th");
	assert.deepEqual(parts.keys, ["subject", "body"]);
});

test("special characters cannot break the link apart", () => {
	const tricky = { name: "A&B ?#=", email: "x+tag@example.com", subject: "Q&A ?#= 100%", message: "Line 1\nLine 2 & more?#สวัสดี 🎉 100%" };
	const link = buildMailtoLink(tricky, RECIPIENT);
	assert.equal(/[\s#]/.test(link), false, "link must not contain raw spaces, line breaks or #");
	const parts = parseMailto(link);
	assert.deepEqual(parts.keys, ["subject", "body"]);
	assert.equal(parts.subject, "[Website] Q&A ?#= 100%");
	assert.ok(parts.body.startsWith("Line 1\nLine 2 & more?#สวัสดี 🎉 100%"));
	assert.ok(parts.body.endsWith("x+tag@example.com"));
});

test("leading and trailing spaces are trimmed", () => {
	const parts = parseMailto(buildMailtoLink({ name: "  Nok ", email: " nok@example.com ", subject: "  Hello  ", message: "  hi  " }, `  ${RECIPIENT} `));
	assert.equal(parts.address, RECIPIENT);
	assert.equal(parts.subject, "[Website] Hello");
	assert.equal(parts.body, "hi\n\n--\nNok\nnok@example.com");
});

test("invalid fields make buildMailtoLink throw RangeError", () => {
	assert.throws(() => buildMailtoLink({ ...good, email: "nope" }, RECIPIENT), RangeError);
	assert.throws(() => buildMailtoLink({ ...good, message: "" }, RECIPIENT), RangeError);
	assert.throws(() => buildMailtoLink({ ...good, subject: "   " }, RECIPIENT), RangeError);
});

test("line breaks in the subject become single spaces (a mail subject is one line)", () => {
	const parts = parseMailto(buildMailtoLink({ ...good, subject: "Line one\r\n\tLine two" }, RECIPIENT));
	assert.equal(parts.subject, "[Website] Line one Line two");
});

test("bad recipient throws", () => {
	assert.throws(() => buildMailtoLink(good, ""), RangeError);
	assert.throws(() => buildMailtoLink(good, "not-an-email"), RangeError);
	assert.throws(() => buildMailtoLink(good, null), TypeError);
	assert.throws(() => buildMailtoLink(good, 123), TypeError);
});

test("each problem also comes back as a short code (used for the Thai messages)", () => {
	assert.deepEqual({ ...validateContactFields(good).codes }, {});
	const empty = validateContactFields({ name: " ", email: "", subject: "\n", message: "" });
	assert.deepEqual({ ...empty.codes }, { name: "empty", email: "empty", subject: "empty", message: "empty" });
	const tooLong = validateContactFields({
		name: "n".repeat(LIMITS.name + 1),
		email: "not-an-email",
		subject: "s".repeat(LIMITS.subject + 1),
		message: "m".repeat(LIMITS.message + 1)
	});
	assert.deepEqual({ ...tooLong.codes }, { name: "too-long", email: "invalid", subject: "too-long", message: "too-long" });
	assert.ok(Object.isFrozen(tooLong.codes));
	assert.deepEqual(Object.keys(tooLong.codes).sort(), Object.keys(tooLong.errors).sort());
});
