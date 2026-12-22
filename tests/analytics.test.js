/*
 * Unit tests for assets/js/analytics.js (pure logic), checked against the real pages too.
 * Uses only Node.js built-ins. Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const core = require("../assets/js/analytics.js");

const ROOT = path.join(__dirname, "..");
const readPage = (name) => fs.readFileSync(path.join(ROOT, name), "utf8");
const box = (name, top, bottom) => ({ name, top, bottom });

/* ---------- Settings ---------- */

test("only statistics are allowed; everything about advertising is off", () => {
	assert.deepEqual({ ...core.CONSENT_SETTINGS }, {
		analytics_storage: "granted",
		ad_storage: "denied",
		ad_user_data: "denied",
		ad_personalization: "denied"
	});
	assert.equal(core.CONFIG_SETTINGS.allow_google_signals, false);
	assert.equal(core.CONFIG_SETTINGS.allow_ad_personalization_signals, false);
	for (const value of [core, core.CONSENT_SETTINGS, core.CONFIG_SETTINGS, core.CHOICES, core.LIVE_HOSTS]) {
		assert.ok(Object.isFrozen(value));
	}
});

test("the measurement ID has Google's format", () => {
	assert.match(core.MEASUREMENT_ID, /^G-[A-Z0-9]+$/);
});

/* ---------- parseChoice ---------- */

test("parseChoice accepts only the two exact choices", () => {
	assert.equal(core.parseChoice("accepted"), "accepted");
	assert.equal(core.parseChoice("refused"), "refused");
	for (const value of [null, undefined, "", "ACCEPTED", " accepted", "true", true, 1, {}, ["accepted"], "constructor"]) {
		assert.equal(core.parseChoice(value), null, `value: ${String(value)}`);
	}
});

/* ---------- isLiveHost ---------- */

test("isLiveHost is true on the live addresses, in any letter case", () => {
	for (const host of ["www.amnuay.net", "amnuay.net", "amnuaym.github.io", "WWW.Amnuay.NET"]) {
		assert.equal(core.isLiveHost(host), true, host);
	}
});

test("isLiveHost is false for previews, local tests and look-alike addresses", () => {
	for (const host of ["", "localhost", "127.0.0.1", "claude.ai", "amnuay.net.example.com", "notamnuay.net", "github.io"]) {
		assert.equal(core.isLiveHost(host), false, host);
	}
	assert.throws(() => core.isLiveHost(null), TypeError);
	assert.throws(() => core.isLiveHost(undefined), TypeError);
});

/* ---------- sectionsInView ---------- */

test("a short section counts from exactly half visible", () => {
	assert.deepEqual([...core.sectionsInView([box("about", 600, 1000)], 800)], ["about"]);
	assert.deepEqual([...core.sectionsInView([box("about", 601, 1001)], 800)], []);
});

test("a section taller than the screen counts from half of the screen", () => {
	assert.deepEqual([...core.sectionsInView([box("experience", 400, 5000)], 800)], ["experience"]);
	assert.deepEqual([...core.sectionsInView([box("experience", 401, 5000)], 800)], []);
	assert.deepEqual([...core.sectionsInView([box("experience", -4000, 400)], 800)], ["experience"]);
	assert.deepEqual([...core.sectionsInView([box("experience", -4000, 399)], 800)], []);
	assert.deepEqual([...core.sectionsInView([box("experience", -4000, 5000)], 800)], ["experience"]);
});

test("several short sections can be in view together, in page order", () => {
	const names = core.sectionsInView([box("blog", 0, 300), box("about", 300, 600), box("contact", 900, 1500)], 800);
	assert.deepEqual([...names], ["blog", "about"]);
	assert.ok(Object.isFrozen(names));
});

test("sections off screen or with no height never count", () => {
	assert.deepEqual([...core.sectionsInView([box("about", -500, 0), box("blog", 800, 900), box("contact", 100, 100)], 800)], []);
	assert.deepEqual([...core.sectionsInView([], 800)], []);
});

test("sectionsInView rejects bad input", () => {
	assert.throws(() => core.sectionsInView(null, 800), TypeError);
	assert.throws(() => core.sectionsInView([], "800"), TypeError);
	assert.throws(() => core.sectionsInView([], NaN), TypeError);
	assert.throws(() => core.sectionsInView([], 0), RangeError);
	assert.throws(() => core.sectionsInView([], -1), RangeError);
	assert.throws(() => core.sectionsInView([box("about", NaN, 10)], 800), TypeError);
	assert.throws(() => core.sectionsInView([box("about", 0, Infinity)], 800), TypeError);
	assert.throws(() => core.sectionsInView([box("about", 10, 0)], 800), RangeError);
	assert.throws(() => core.sectionsInView([box("Bad Name", 0, 10)], 800), RangeError);
});

/* ---------- sectionEvent ---------- */

test("sectionEvent holds the section name and nothing else", () => {
	const event = core.sectionEvent("career-path");
	assert.equal(event.name, "section_view");
	assert.deepEqual({ ...event.parameters }, { section_name: "career-path" });
	assert.ok(Object.isFrozen(event) && Object.isFrozen(event.parameters));
});

test("sectionEvent refuses anything that is not a plain section name, such as an email address", () => {
	for (const name of ["", " ", "someone@example.com", "About", "a b", "-about", "about-", "a--b", "1st", "x".repeat(101)]) {
		assert.throws(() => core.sectionEvent(name), RangeError, `name: "${name}"`);
	}
	assert.doesNotThrow(() => core.sectionEvent("x".repeat(100)));
	assert.throws(() => core.sectionEvent(null), TypeError);
	assert.throws(() => core.sectionEvent(5), TypeError);
});

/* ---------- Cookies ---------- */

test("analyticsCookieNames finds only Google Analytics cookies", () => {
	assert.deepEqual([...core.analyticsCookieNames("_ga=GA1.1.1.2; theme=_ga; _ga_2N59M8NH6V=GS1; _gab=1; my_ga=2; _ga_=3")],
		["_ga", "_ga_2N59M8NH6V"]);
	assert.deepEqual([...core.analyticsCookieNames("")], []);
	assert.throws(() => core.analyticsCookieNames(null), TypeError);
});

test("cookieDomains lists the host and its parents, but no bare ending", () => {
	assert.deepEqual([...core.cookieDomains("www.amnuay.net")], ["www.amnuay.net", "amnuay.net"]);
	assert.deepEqual([...core.cookieDomains("amnuay.net")], ["amnuay.net"]);
	assert.deepEqual([...core.cookieDomains("localhost")], []);
	assert.deepEqual([...core.cookieDomains("")], []);
	assert.throws(() => core.cookieDomains(undefined), TypeError);
});

/* ---------- The real pages ---------- */

test("every main section of the home page has its own valid tracking name", () => {
	const main = readPage("index.html").match(/<main[\s\S]*<\/main>/)[0];
	const sections = main.match(/<section\b[^>]*>/g);
	const names = sections.map((tag) => (tag.match(/data-track="([^"]*)"/) || [])[1]);
	assert.deepEqual(names, [
		"intro", "career-path", "portfolio", "experience", "education", "volunteering", "blog", "about", "contact"
	]);
	names.forEach((name) => assert.doesNotThrow(() => core.sectionEvent(name)));
});

test("no page loads Google by itself, before the visitor is asked", () => {
	for (const name of ["index.html", "blog/post-1.html", "blog/post-2.html", "blog/private.html"]) {
		assert.doesNotMatch(readPage(name), /googletagmanager|google-analytics|GTM-/, name);
	}
});
