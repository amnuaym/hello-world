/*
 * Unit tests for assets/js/i18n.js (pure logic) and assets/js/i18n-th.js (Thai text),
 * checked against the real index.html. Uses only Node.js built-ins.
 * Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const core = require("../assets/js/i18n.js");
const thai = require("../assets/js/i18n-th.js");
const contact = require("../assets/js/contact.js");

const INDEX_HTML = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const THAI_LETTER = /[\u0E00-\u0E7F]/;

/** Every key the home page names, from data-i18n="key" and data-i18n-attr="attr:key; ...". */
function keysUsedByPage(html) {
	const keys = new Set();
	for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) {
		keys.add(match[1]);
	}
	for (const match of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
		for (const entry of core.parseAttributeSpec(match[1])) {
			keys.add(entry.key);
		}
	}
	return keys;
}

/* ---------- parseLanguage and pickStartLanguage ---------- */

test("parseLanguage accepts the two languages in any case and with spaces", () => {
	assert.equal(core.parseLanguage("en"), "en");
	assert.equal(core.parseLanguage("th"), "th");
	assert.equal(core.parseLanguage(" TH "), "th");
	assert.equal(core.parseLanguage("En"), "en");
});

test("parseLanguage returns null for anything else", () => {
	for (const value of ["", "  ", "fr", "thai", "en-US", null, undefined, 1, {}, [], true]) {
		assert.equal(core.parseLanguage(value), null, `value: ${String(value)}`);
	}
});

test("English is the default and the first language offered", () => {
	assert.equal(core.DEFAULT_LANGUAGE, "en");
	assert.equal(core.LANGUAGES[0], "en");
	assert.ok(Object.isFrozen(core.LANGUAGES));
});

test("pickStartLanguage starts in English unless Thai was chosen earlier in the tab", () => {
	assert.equal(core.pickStartLanguage(null), "en");
	assert.equal(core.pickStartLanguage(undefined), "en");
	assert.equal(core.pickStartLanguage("garbage"), "en");
	assert.equal(core.pickStartLanguage(42), "en");
	assert.equal(core.pickStartLanguage("th"), "th");
	assert.equal(core.pickStartLanguage("en"), "en");
});

/* ---------- assertDictionary ---------- */

test("assertDictionary accepts a good dictionary and the real Thai one", () => {
	assert.doesNotThrow(() => core.assertDictionary({ "a.b": "ข้อความ" }));
	assert.doesNotThrow(() => core.assertDictionary({}));
	assert.doesNotThrow(() => core.assertDictionary(thai));
});

test("assertDictionary rejects wrong shapes, bad keys and empty text", () => {
	assert.throws(() => core.assertDictionary(null), TypeError);
	assert.throws(() => core.assertDictionary([]), TypeError);
	assert.throws(() => core.assertDictionary("text"), TypeError);
	assert.throws(() => core.assertDictionary({ "Bad Key": "x" }), RangeError);
	assert.throws(() => core.assertDictionary({ ".lead": "x" }), RangeError);
	assert.throws(() => core.assertDictionary({ "a..b": "x" }), RangeError);
	assert.throws(() => core.assertDictionary({ "a.b": 5 }), TypeError);
	assert.throws(() => core.assertDictionary({ "a.b": "   " }), RangeError);
});

/* ---------- textFor ---------- */

test("textFor gives the English text in English and the Thai text in Thai", () => {
	const dictionary = { "nav.blog": "บล็อก" };
	assert.equal(core.textFor(dictionary, "en", "nav.blog", "Blog"), "Blog");
	assert.equal(core.textFor(dictionary, "th", "nav.blog", "Blog"), "บล็อก");
});

test("textFor in English does not need the key to be in the dictionary", () => {
	assert.equal(core.textFor({}, "en", "not.there", "Kept"), "Kept");
});

test("textFor fails loudly on a missing Thai key instead of showing nothing", () => {
	assert.throws(() => core.textFor({}, "th", "not.there", "x"), /no th text for key "not.there"/);
});

test("textFor rejects bad languages, bad keys and wrong types", () => {
	assert.throws(() => core.textFor({}, "fr", "a.b", "x"), RangeError);
	assert.throws(() => core.textFor({}, "TH", "a.b", "x"), RangeError);
	assert.throws(() => core.textFor({}, "th", "A B", "x"), RangeError);
	assert.throws(() => core.textFor({}, "th", 5, "x"), TypeError);
	assert.throws(() => core.textFor({}, "th", "a.b", null), TypeError);
	assert.throws(() => core.textFor(null, "th", "a.b", "x"), TypeError);
});

test("textFor does not read keys inherited from Object.prototype", () => {
	assert.throws(() => core.textFor({}, "th", "constructor", "x"), RangeError);
});

/* ---------- parseAttributeSpec ---------- */

test("parseAttributeSpec reads one or more attribute:key pairs, ignoring spaces and empty parts", () => {
	const spec = core.parseAttributeSpec(" aria-label : nav.label ; title:hero.title ;");
	assert.deepEqual(spec.map((e) => ({ ...e })), [
		{ attribute: "aria-label", key: "nav.label" },
		{ attribute: "title", key: "hero.title" }
	]);
	assert.ok(Object.isFrozen(spec));
	assert.ok(Object.isFrozen(spec[0]));
});

test("parseAttributeSpec rejects empty and badly formed specs", () => {
	assert.throws(() => core.parseAttributeSpec(""), RangeError);
	assert.throws(() => core.parseAttributeSpec(" ; ; "), RangeError);
	assert.throws(() => core.parseAttributeSpec("aria-label"), RangeError);
	assert.throws(() => core.parseAttributeSpec("aria-label:a:b"), RangeError);
	assert.throws(() => core.parseAttributeSpec("aria-label:"), RangeError);
	assert.throws(() => core.parseAttributeSpec("aria-label:a.b;aria-label:c.d"), RangeError);
	assert.throws(() => core.parseAttributeSpec(null), TypeError);
});

test("parseAttributeSpec refuses attributes that could change links or run code", () => {
	for (const attribute of ["href", "src", "onclick", "style", "class", "id"]) {
		assert.throws(() => core.parseAttributeSpec(`${attribute}:a.b`), RangeError, attribute);
	}
});

/* ---------- formatText ---------- */

test("formatText fills placeholders, including repeats and numbers", () => {
	assert.equal(core.formatText("ไม่เกิน {limit} ตัวอักษร", { limit: 100 }), "ไม่เกิน 100 ตัวอักษร");
	assert.equal(core.formatText("{a}-{a}-{b}", { a: "x", b: 0 }), "x-x-0");
	assert.equal(core.formatText("no placeholders", {}), "no placeholders");
	assert.equal(core.formatText("", {}), "");
});

test("formatText fails on a missing value or wrong types", () => {
	assert.throws(() => core.formatText("{limit}", {}), /no value given for \{limit\}/);
	assert.throws(() => core.formatText("{limit}", { limit: null }), TypeError);
	assert.throws(() => core.formatText("{limit}", { limit: {} }), TypeError);
	assert.throws(() => core.formatText(5, {}), TypeError);
	assert.throws(() => core.formatText("x", null), TypeError);
	assert.throws(() => core.formatText("x", []), TypeError);
});

/* ---------- The Thai text against the real home page ---------- */

test("the Thai dictionary is frozen", () => {
	assert.ok(Object.isFrozen(thai));
});

test("every key on the home page has Thai text", () => {
	const missing = [...keysUsedByPage(INDEX_HTML)].filter((key) => !Object.hasOwn(thai, key));
	assert.deepEqual(missing, []);
});

test("every Thai text is used by the page or by the contact form", () => {
	const used = keysUsedByPage(INDEX_HTML);
	const unused = Object.keys(thai).filter((key) => !used.has(key) && !key.startsWith("form.status.") && !key.startsWith("form.error."));
	assert.deepEqual(unused, []);
});

test("every Thai text really contains Thai letters", () => {
	const notThai = Object.entries(thai).filter(([, text]) => !THAI_LETTER.test(text)).map(([key]) => key);
	assert.deepEqual(notThai, []);
});

test("Thai form messages exist for every error code the contact form can give", () => {
	const longText = "x".repeat(2000);
	const cases = [
		{ name: "", email: "", subject: "", message: "" },
		{ name: longText, email: "not-an-email", subject: longText, message: longText }
	];
	for (const fields of cases) {
		const check = contact.validateContactFields(fields);
		for (const [field, code] of Object.entries(check.codes)) {
			const key = `form.error.${field}.${code}`;
			assert.ok(Object.hasOwn(thai, key), `missing ${key}`);
			assert.doesNotThrow(() => core.formatText(thai[key], { limit: contact.LIMITS[field] }));
		}
	}
	for (const which of ["fix", "opening", "failed"]) {
		assert.ok(Object.hasOwn(thai, `form.status.${which}`), which);
	}
	assert.equal(core.formatText(thai["form.status.failed"], { recipient: "a@b.co" }).includes("a@b.co"), true);
});

test("the blog section is marked English and only its note is translated", () => {
	const start = INDEX_HTML.indexOf('<section id="blog"');
	const end = INDEX_HTML.indexOf("</section>", start);
	assert.ok(start > 0 && end > start, "blog section not found");
	const blog = INDEX_HTML.slice(start, end);
	assert.match(blog, /<section id="blog"[^>]*\slang="en"/);
	assert.deepEqual([...keysUsedByPage(blog)], ["blog.english-only"]);
});

test("elements whose text is swapped hold plain text only (no inner tags to lose)", () => {
	for (const match of INDEX_HTML.matchAll(/<([a-z0-9]+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
		assert.ok(!match[3].includes("<"), `data-i18n="${match[2]}" wraps other tags`);
		assert.ok(match[3].trim() !== "", `data-i18n="${match[2]}" has no English text`);
	}
});
