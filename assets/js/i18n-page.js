/*
 * i18n-page.js — connects the EN / ไทย switch at the top of the page to the text.
 *
 * - Every visit starts in English. A visitor who picks Thai keeps Thai for the
 *   rest of that browser tab (session storage), for example after opening a
 *   blog post and coming back. Closing the tab forgets the choice.
 * - Elements with data-i18n="key" get their text swapped.
 * - Elements with data-i18n-attr="attribute:key; ..." get those attributes swapped.
 * - The English text is read from the HTML once, so switching back restores it exactly.
 * - The blog section carries lang="en" and has no keys, so it always stays English.
 * - After each switch the page fires a "site:languagechange" event on document
 *   (site.js uses it to redraw form messages).
 *
 * Requires i18n.js (window.SiteI18nCore) and i18n-th.js (window.SiteI18nTh) first.
 * Exposes window.SiteI18n = { getLanguage, text } for other page scripts.
 */
(function () {
	"use strict";

	const core = window.SiteI18nCore;
	const thai = window.SiteI18nTh;
	if (!core || !thai) {
		throw new Error("i18n.js and i18n-th.js must be loaded before i18n-page.js");
	}
	core.assertDictionary(thai);

	const STORAGE_KEY = "site-language";
	const textElements = Array.from(document.querySelectorAll("[data-i18n]"));
	const attributeElements = Array.from(document.querySelectorAll("[data-i18n-attr]"));

	// Read the English originals once (frozen so nothing can change them later).
	const englishText = new Map(textElements.map((element) => [element, element.textContent]));
	const englishAttributes = new Map(attributeElements.map((element) => {
		const spec = core.parseAttributeSpec(element.getAttribute("data-i18n-attr"));
		const originals = spec.map((entry) => Object.freeze({
			attribute: entry.attribute,
			key: entry.key,
			english: element.getAttribute(entry.attribute) || ""
		}));
		return [element, Object.freeze(originals)];
	}));

	let currentLanguage = core.DEFAULT_LANGUAGE;

	/** Session storage can be switched off (private modes, strict settings). Say so in the console and carry on. */
	function readSavedLanguage() {
		try {
			return window.sessionStorage.getItem(STORAGE_KEY);
		} catch (error) {
			console.warn("Language choice cannot be read from session storage:", error);
			return null;
		}
	}

	function saveLanguage(language) {
		try {
			window.sessionStorage.setItem(STORAGE_KEY, language);
		} catch (error) {
			console.warn("Language choice cannot be saved to session storage:", error);
		}
	}

	function applyLanguage(language) {
		for (const [element, english] of englishText) {
			const key = element.getAttribute("data-i18n");
			element.textContent = core.textFor(thai, language, key, english);
		}
		for (const [element, entries] of englishAttributes) {
			for (const entry of entries) {
				element.setAttribute(entry.attribute, core.textFor(thai, language, entry.key, entry.english));
			}
		}
		// The blog note sits inside the English-only blog section, so name its language when it shows Thai.
		for (const element of document.querySelectorAll("body [lang='en'] [data-i18n]")) {
			if (language === core.DEFAULT_LANGUAGE) {
				element.removeAttribute("lang");
			} else {
				element.setAttribute("lang", language);
			}
		}
		document.documentElement.setAttribute("lang", language);
		for (const button of document.querySelectorAll(".lang-option")) {
			button.setAttribute("aria-pressed", button.getAttribute("data-lang") === language ? "true" : "false");
		}
		currentLanguage = language;
		document.dispatchEvent(new CustomEvent("site:languagechange", { detail: { language } }));
	}

	/**
	 * Thai text for a key, or the English fallback when English is showing.
	 * @param {string} key
	 * @param {string} english
	 * @returns {string}
	 */
	function text(key, english) {
		return core.textFor(thai, currentLanguage, key, english);
	}

	window.SiteI18n = Object.freeze({
		getLanguage: () => currentLanguage,
		text
	});

	const switcher = document.querySelector(".lang-switch");
	if (switcher) {
		switcher.addEventListener("click", function (event) {
			const button = event.target.closest(".lang-option");
			if (!button) {
				return;
			}
			const language = core.parseLanguage(button.getAttribute("data-lang"));
			if (language === null) {
				throw new Error("Language button has an unknown data-lang value");
			}
			saveLanguage(language);
			applyLanguage(language);
		});
		switcher.hidden = false; // Only useful with JavaScript, so it stays hidden without it.
	}

	const startLanguage = core.pickStartLanguage(readSavedLanguage());
	if (startLanguage !== core.DEFAULT_LANGUAGE) {
		applyLanguage(startLanguage);
	}
}());
