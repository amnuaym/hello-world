/*
 * analytics.js — pure logic for counting section visits with Google Analytics.
 *
 * Decides what a saved consent choice means, on which addresses visits are
 * counted, which sections a visitor is looking at, and what is sent to Google.
 * The page script (analytics-page.js) does the actual work on the page.
 *
 * Every function here is pure: no DOM, storage or network access, frozen results.
 * Works in the browser (window.SiteAnalytics) and in Node.js (module.exports)
 * so it can be unit tested with the built-in "node:test" runner.
 */
(function (root, factory) {
	"use strict";
	const api = factory();
	if (typeof module === "object" && module !== null && module.exports) {
		module.exports = api;
	} else {
		root.SiteAnalytics = api;
	}
}(typeof self !== "undefined" ? self : this, function () {
	"use strict";

	/** The website's Google Analytics measurement ID (identifier). It is public by design. */
	const MEASUREMENT_ID = "G-2N59M8NH6V";

	/** Visits are counted only on these addresses, so previews and local tests never reach the reports. */
	const LIVE_HOSTS = Object.freeze(["www.amnuay.net", "amnuay.net", "amnuaym.github.io"]);

	/** What a visitor can choose. No saved choice means: ask, and send nothing. */
	const CHOICES = Object.freeze({ ACCEPTED: "accepted", REFUSED: "refused" });

	/** A section must stay in view this long to count, so scrolling past it does not. */
	const DWELL_MILLISECONDS = 1000;

	/** Share of the section, or of the screen for a tall section, that must be visible. */
	const VISIBLE_SHARE = 0.5;

	/** Lower-case words joined by "-", for example "career-path". Google allows 100 characters. */
	const SECTION_NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
	const SECTION_NAME_LIMIT = 100;

	/** Only statistics are switched on; everything about advertising stays off. */
	const CONSENT_SETTINGS = Object.freeze({
		analytics_storage: "granted",
		ad_storage: "denied",
		ad_user_data: "denied",
		ad_personalization: "denied"
	});
	const CONFIG_SETTINGS = Object.freeze({
		allow_google_signals: false,
		allow_ad_personalization_signals: false
	});

	/**
	 * Read a saved consent choice.
	 * @param {unknown} value  what the page found in local storage (may be null)
	 * @returns {"accepted"|"refused"|null} null when there is no valid choice, so the visitor is asked
	 */
	function parseChoice(value) {
		return Object.values(CHOICES).find((choice) => choice === value) || null;
	}

	/**
	 * @param {string} hostname  for example window.location.hostname
	 * @returns {boolean} true on the live website only
	 * @throws {TypeError} when hostname is not a string
	 */
	function isLiveHost(hostname) {
		if (typeof hostname !== "string") {
			throw new TypeError("hostname must be a string");
		}
		return LIVE_HOSTS.includes(hostname.toLowerCase());
	}

	/** @throws {TypeError|RangeError} when the name is not a valid section name */
	function assertSectionName(name) {
		if (typeof name !== "string") {
			throw new TypeError("section name must be a string");
		}
		if (name.length > SECTION_NAME_LIMIT || !SECTION_NAME_PATTERN.test(name)) {
			throw new RangeError(`section name is badly formed: "${name}"`);
		}
	}

	/**
	 * Names of the sections a visitor is looking at now.
	 * A section counts when half of it is visible, or when it fills half of the screen.
	 * @param {ReadonlyArray<Readonly<{name: string, top: number, bottom: number}>>} boxes
	 *   positions measured from the top of the screen, in pixels
	 * @param {number} viewportHeight  screen height in pixels
	 * @returns {ReadonlyArray<string>}
	 * @throws {TypeError} for wrong argument types
	 * @throws {RangeError} for a bad name, a screen height that is not above zero, or a bottom above its top
	 */
	function sectionsInView(boxes, viewportHeight) {
		if (!Array.isArray(boxes)) {
			throw new TypeError("boxes must be an array");
		}
		if (!Number.isFinite(viewportHeight)) {
			throw new TypeError("viewportHeight must be a finite number");
		}
		if (viewportHeight <= 0) {
			throw new RangeError("viewportHeight must be above zero");
		}
		return Object.freeze(boxes.filter((box) => {
			assertSectionName(box.name);
			if (!Number.isFinite(box.top) || !Number.isFinite(box.bottom)) {
				throw new TypeError(`position of "${box.name}" must be finite numbers`);
			}
			if (box.bottom < box.top) {
				throw new RangeError(`bottom of "${box.name}" is above its top`);
			}
			const height = box.bottom - box.top;
			const visible = Math.min(box.bottom, viewportHeight) - Math.max(box.top, 0);
			return visible > 0 && visible >= VISIBLE_SHARE * Math.min(height, viewportHeight);
		}).map((box) => box.name));
	}

	/**
	 * The event sent to Google for one section. It holds the section's name and nothing about the visitor.
	 * @param {string} name
	 * @returns {Readonly<{name: "section_view", parameters: Readonly<{section_name: string}>}>}
	 * @throws {TypeError|RangeError} when the name is not a valid section name
	 */
	function sectionEvent(name) {
		assertSectionName(name);
		return Object.freeze({
			name: "section_view",
			parameters: Object.freeze({ section_name: name })
		});
	}

	/**
	 * Names of the Google Analytics cookies in a document.cookie text ("_ga" and "_ga_...").
	 * @param {string} cookieText
	 * @returns {ReadonlyArray<string>}
	 * @throws {TypeError} when cookieText is not a string
	 */
	function analyticsCookieNames(cookieText) {
		if (typeof cookieText !== "string") {
			throw new TypeError("cookieText must be a string");
		}
		return Object.freeze(cookieText.split(";")
			.map((part) => part.split("=")[0].trim())
			.filter((name) => /^_ga(?:_[A-Za-z0-9]+)?$/.test(name)));
	}

	/**
	 * Domains a cookie may have been saved under: the host itself and each parent with a dot in it.
	 * @param {string} hostname  for example "www.amnuay.net"
	 * @returns {ReadonlyArray<string>} for example ["www.amnuay.net", "amnuay.net"]
	 * @throws {TypeError} when hostname is not a string
	 */
	function cookieDomains(hostname) {
		if (typeof hostname !== "string") {
			throw new TypeError("hostname must be a string");
		}
		const labels = hostname.split(".");
		return Object.freeze(labels
			.map((label, index) => labels.slice(index).join("."))
			.filter((domain) => domain.includes(".")));
	}

	return Object.freeze({
		MEASUREMENT_ID,
		LIVE_HOSTS,
		CHOICES,
		DWELL_MILLISECONDS,
		CONSENT_SETTINGS,
		CONFIG_SETTINGS,
		parseChoice,
		isLiveHost,
		sectionsInView,
		sectionEvent,
		analyticsCookieNames,
		cookieDomains
	});
}));
