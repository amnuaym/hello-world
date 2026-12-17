/*
 * i18n.js — pure logic for the English / Thai (ไทย) language switch.
 *
 * English is the language written in the HTML and the language every visit
 * starts in. Thai text lives in i18n-th.js. The page script (i18n-page.js)
 * uses these functions to decide which text to show.
 *
 * Every function here is pure: no DOM access, no storage access, frozen results.
 * Works in the browser (window.SiteI18nCore) and in Node.js (module.exports)
 * so it can be unit tested with the built-in "node:test" runner.
 */
(function (root, factory) {
	"use strict";
	const api = factory();
	if (typeof module === "object" && module !== null && module.exports) {
		module.exports = api;
	} else {
		root.SiteI18nCore = api;
	}
}(typeof self !== "undefined" ? self : this, function () {
	"use strict";

	/** Languages the site offers. English is first and is the default. */
	const LANGUAGES = Object.freeze(["en", "th"]);
	const DEFAULT_LANGUAGE = "en";

	/** A key names one piece of text, for example "nav.portfolio" or "job.kwi.summary". */
	const KEY_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;

	/** An attribute the page lets us translate (others are never touched). */
	const TRANSLATABLE_ATTRIBUTES = Object.freeze(["aria-label", "alt", "title", "content"]);

	/**
	 * Turn a stored or requested value into a supported language code.
	 * @param {unknown} value  a value such as "th", "EN" or null
	 * @returns {"en"|"th"|null} the language, or null when the value names none we offer
	 */
	function parseLanguage(value) {
		if (typeof value !== "string") {
			return null;
		}
		const code = value.trim().toLowerCase();
		return LANGUAGES.includes(code) ? code : null;
	}

	/**
	 * Choose the language to show when a page opens.
	 * A visitor's choice from earlier in the same browser tab wins; otherwise English.
	 * @param {unknown} savedValue  what the page found in session storage (may be null)
	 * @returns {"en"|"th"}
	 */
	function pickStartLanguage(savedValue) {
		return parseLanguage(savedValue) || DEFAULT_LANGUAGE;
	}

	/**
	 * Check that a dictionary is a plain object of key -> non-empty text.
	 * @param {unknown} dictionary
	 * @throws {TypeError} when the dictionary or one of its values has the wrong type
	 * @throws {RangeError} when a key is badly formed or a value is empty
	 */
	function assertDictionary(dictionary) {
		if (dictionary === null || typeof dictionary !== "object" || Array.isArray(dictionary)) {
			throw new TypeError("dictionary must be an object of key -> text");
		}
		for (const [key, text] of Object.entries(dictionary)) {
			if (!KEY_PATTERN.test(key)) {
				throw new RangeError(`dictionary key is badly formed: "${key}"`);
			}
			if (typeof text !== "string") {
				throw new TypeError(`dictionary text for "${key}" must be a string`);
			}
			if (text.trim() === "") {
				throw new RangeError(`dictionary text for "${key}" is empty`);
			}
		}
	}

	/**
	 * Find the text to show for one key.
	 * @param {Readonly<Record<string, string>>} dictionary  the Thai dictionary
	 * @param {"en"|"th"} language  the language being shown
	 * @param {string} key  the text's key
	 * @param {string} englishText  the English text from the HTML
	 * @returns {string} englishText for English, the dictionary text for Thai
	 * @throws {TypeError} for wrong argument types
	 * @throws {RangeError} for an unknown language, a badly formed key, or a key missing from the dictionary
	 */
	function textFor(dictionary, language, key, englishText) {
		if (typeof key !== "string" || typeof englishText !== "string") {
			throw new TypeError("key and englishText must be strings");
		}
		if (!KEY_PATTERN.test(key)) {
			throw new RangeError(`key is badly formed: "${key}"`);
		}
		if (parseLanguage(language) !== language) {
			throw new RangeError(`language must be one of: ${LANGUAGES.join(", ")}`);
		}
		if (language === DEFAULT_LANGUAGE) {
			return englishText;
		}
		assertDictionary(dictionary);
		if (!Object.prototype.hasOwnProperty.call(dictionary, key)) {
			throw new RangeError(`no ${language} text for key "${key}"`);
		}
		return dictionary[key];
	}

	/**
	 * Read a data-i18n-attr value such as "aria-label:hero.photo; title:hero.photo-title".
	 * @param {string} spec
	 * @returns {ReadonlyArray<Readonly<{attribute: string, key: string}>>}
	 * @throws {TypeError} when spec is not a string
	 * @throws {RangeError} when the spec is empty, badly formed, names an attribute
	 *   we do not translate, or names the same attribute twice
	 */
	function parseAttributeSpec(spec) {
		if (typeof spec !== "string") {
			throw new TypeError("spec must be a string");
		}
		const parts = spec.split(";").map((part) => part.trim()).filter((part) => part !== "");
		if (parts.length === 0) {
			throw new RangeError("spec is empty");
		}
		const seen = new Set();
		return Object.freeze(parts.map((part) => {
			const pieces = part.split(":");
			if (pieces.length !== 2) {
				throw new RangeError(`spec part must look like "attribute:key": "${part}"`);
			}
			const attribute = pieces[0].trim();
			const key = pieces[1].trim();
			if (!TRANSLATABLE_ATTRIBUTES.includes(attribute)) {
				throw new RangeError(`attribute "${attribute}" is not one we translate`);
			}
			if (!KEY_PATTERN.test(key)) {
				throw new RangeError(`key is badly formed: "${key}"`);
			}
			if (seen.has(attribute)) {
				throw new RangeError(`attribute "${attribute}" is named twice`);
			}
			seen.add(attribute);
			return Object.freeze({ attribute, key });
		}));
	}

	/**
	 * Fill {name} placeholders in a message, for example "under {limit} characters".
	 * @param {string} template
	 * @param {Readonly<Record<string, string|number>>} values
	 * @returns {string}
	 * @throws {TypeError} for wrong argument types
	 * @throws {RangeError} when the template uses a placeholder that values does not give
	 */
	function formatText(template, values) {
		if (typeof template !== "string") {
			throw new TypeError("template must be a string");
		}
		if (values === null || typeof values !== "object" || Array.isArray(values)) {
			throw new TypeError("values must be an object");
		}
		return template.replace(/\{([a-zA-Z]+)\}/g, (match, name) => {
			if (!Object.prototype.hasOwnProperty.call(values, name)) {
				throw new RangeError(`no value given for {${name}}`);
			}
			const value = values[name];
			if (typeof value !== "string" && typeof value !== "number") {
				throw new TypeError(`value for {${name}} must be a string or a number`);
			}
			return String(value);
		});
	}

	return Object.freeze({
		LANGUAGES,
		DEFAULT_LANGUAGE,
		TRANSLATABLE_ATTRIBUTES,
		parseLanguage,
		pickStartLanguage,
		assertDictionary,
		textFor,
		parseAttributeSpec,
		formatText
	});
}));
