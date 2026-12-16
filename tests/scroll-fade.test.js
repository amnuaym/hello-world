/*
 * Unit tests for assets/js/scroll-fade.js.
 * Uses only Node.js built-ins (node:test, node:assert). Run: node --test tests/*.test.js
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { DEFAULTS, focusLine, distanceFromLine, opacityForDistance, blockOpacities } =
	require(path.join(__dirname, "..", "assets", "js", "scroll-fade.js"));

const VH = 800; // A typical laptop screen height in pixels.

/* ---------- focusLine ---------- */

test("focus line is at the top edge when the page is at the very top", () => {
	assert.equal(focusLine(0, 5000, VH), 0);
});

test("focus line is in the middle of the screen for most of the page", () => {
	assert.equal(focusLine(400, 5000, VH), 400);
	assert.equal(focusLine(2500, 5000, VH), 400);
	assert.equal(focusLine(4600, 5000, VH), 400);
});

test("focus line slides smoothly near the top and bottom", () => {
	assert.equal(focusLine(200, 5000, VH), 200);
	assert.equal(focusLine(4800, 5000, VH), 600);
});

test("focus line is at the bottom edge when the page is at the very bottom", () => {
	assert.equal(focusLine(5000, 5000, VH), VH);
});

test("focus line clamps over-scroll (for example iOS bounce) to the page range", () => {
	assert.equal(focusLine(-120, 5000, VH), 0);
	assert.equal(focusLine(5300, 5000, VH), VH);
});

test("focus line uses a shorter slide zone on a page that scrolls less than a screen", () => {
	// maxScroll 300 means zones of 150 at each end, which never overlap.
	assert.equal(focusLine(0, 300, VH), 0);
	assert.equal(focusLine(75, 300, VH), 200);
	assert.equal(focusLine(150, 300, VH), 400);
	assert.equal(focusLine(300, 300, VH), VH);
});

test("focus line never moves backwards as the page scrolls down", () => {
	let previous = -1;
	for (let y = 0; y <= 1000; y += 7) {
		const line = focusLine(y, 1000, VH);
		assert.ok(line >= previous, `line went back at scrollY ${y}`);
		previous = line;
	}
});

test("focus line is the middle when the page does not scroll", () => {
	assert.equal(focusLine(0, 0, VH), 400);
});

test("focus line rejects bad input", () => {
	assert.throws(() => focusLine(Number.NaN, 100, VH), TypeError);
	assert.throws(() => focusLine("0", 100, VH), TypeError);
	assert.throws(() => focusLine(0, Infinity, VH), TypeError);
	assert.throws(() => focusLine(0, -1, VH), RangeError);
	assert.throws(() => focusLine(0, 100, 0), RangeError);
	assert.throws(() => focusLine(0, 100, -800), RangeError);
});

/* ---------- distanceFromLine ---------- */

test("distance is 0 when the line crosses the section, including its edges", () => {
	assert.equal(distanceFromLine(100, 900, 400), 0);
	assert.equal(distanceFromLine(100, 900, 100), 0);
	assert.equal(distanceFromLine(100, 900, 900), 0);
});

test("distance is measured to the nearest edge above or below", () => {
	assert.equal(distanceFromLine(600, 1200, 400), 200);
	assert.equal(distanceFromLine(-900, -100, 400), 500);
});

test("a section with no height still works", () => {
	assert.equal(distanceFromLine(400, 400, 400), 0);
	assert.equal(distanceFromLine(450, 450, 400), 50);
});

test("distance rejects bad input", () => {
	assert.throws(() => distanceFromLine(10, 5, 0), RangeError);
	assert.throws(() => distanceFromLine(undefined, 5, 0), TypeError);
	assert.throws(() => distanceFromLine(0, null, 0), TypeError);
	assert.throws(() => distanceFromLine(0, 5, Number.NaN), TypeError);
});

/* ---------- opacityForDistance ---------- */

test("opacity is 1 on the focus line and minOpacity at the fade distance or beyond", () => {
	assert.equal(opacityForDistance(0, 400), 1);
	assert.equal(opacityForDistance(400, 400), 0);
	assert.equal(opacityForDistance(5000, 400), 0);
	assert.equal(opacityForDistance(400, 400, 0.2), 0.2);
});

test("opacity is exactly half way at half the fade distance (smoothstep)", () => {
	assert.equal(opacityForDistance(200, 400), 0.5);
});

test("opacity eases: it changes slowly near the line and fastest in the middle", () => {
	const nearLine = 1 - opacityForDistance(40, 400);
	const middleStep = opacityForDistance(180, 400) - opacityForDistance(220, 400);
	assert.ok(nearLine < middleStep);
});

test("opacity never goes up as distance grows", () => {
	let previous = 2;
	for (let d = 0; d <= 500; d += 5) {
		const value = opacityForDistance(d, 400);
		assert.ok(value <= previous, `opacity rose at distance ${d}`);
		assert.ok(value >= 0 && value <= 1);
		previous = value;
	}
});

test("opacity rejects bad input", () => {
	assert.throws(() => opacityForDistance(-1, 400), RangeError);
	assert.throws(() => opacityForDistance(0, 0), RangeError);
	assert.throws(() => opacityForDistance(0, 400, -0.1), RangeError);
	assert.throws(() => opacityForDistance(0, 400, 1.1), RangeError);
	assert.throws(() => opacityForDistance(0, 400, Number.NaN), TypeError);
});

/* ---------- blockOpacities ---------- */

const layout = Object.freeze([
	{ top: -900, bottom: -100 }, // Well above the screen.
	{ top: -100, bottom: 500 }, // Covers the middle (400).
	{ top: 500, bottom: 1300 }, // Starts 100 below the middle.
	{ top: 1300, bottom: 2000 } // Below the screen.
]);
const midPage = Object.freeze({ scrollY: 2000, maxScroll: 6000, viewportHeight: VH });

test("the section in the middle is fully shown and others fade by distance", () => {
	const result = blockOpacities(layout, midPage);
	assert.equal(result.length, 4);
	assert.equal(result[0], 0);
	assert.equal(result[1], 1);
	assert.ok(result[2] > 0.8 && result[2] < 1, `got ${result[2]}`);
	assert.equal(result[3], 0);
});

test("the result is frozen and the input is not changed", () => {
	const input = layout.map((box) => ({ ...box }));
	const result = blockOpacities(input, midPage);
	assert.ok(Object.isFrozen(result));
	assert.deepEqual(input, layout.map((box) => ({ ...box })));
});

test("at the very top a short block at the top of the page is fully shown", () => {
	const result = blockOpacities([{ top: 0, bottom: 250 }, { top: 250, bottom: 900 }],
		{ scrollY: 0, maxScroll: 3000, viewportHeight: VH });
	assert.equal(result[0], 1);
	assert.ok(result[1] < 1);
});

test("at the very bottom a short block at the end of the page is fully shown", () => {
	const result = blockOpacities([{ top: 200, bottom: 600 }, { top: 600, bottom: 800 }],
		{ scrollY: 3000, maxScroll: 3000, viewportHeight: VH });
	assert.equal(result[1], 1);
	assert.ok(result[0] < 1);
});

test("blocks marked atPageStart / atPageEnd are not dimmed by the header or footer", () => {
	// A 70px header sits above the first block; a 120px footer sits below the last two
	// blocks, which stand side by side (like the contact text and the contact form).
	const blocks = [
		{ top: 70, bottom: 300, atPageStart: true },
		{ top: 300, bottom: 2600 },
		{ top: 2600, bottom: 2780, atPageEnd: true },
		{ top: 2600, bottom: 3080, atPageEnd: true }
	];
	const atTop = blockOpacities(blocks, { scrollY: 0, maxScroll: 2400, viewportHeight: VH });
	assert.equal(atTop[0], 1);
	const shifted = blocks.map((box) => ({ ...box, top: box.top - 2400, bottom: box.bottom - 2400 }));
	const atBottom = blockOpacities(shifted, { scrollY: 2400, maxScroll: 2400, viewportHeight: VH });
	assert.equal(atBottom[2], 1, "the shorter side-by-side block is not dimmed by the footer");
	assert.equal(atBottom[3], 1);
});

test("without the marks, the header and footer gaps do dim the end blocks", () => {
	const atTop = blockOpacities([{ top: 70, bottom: 300 }, { top: 300, bottom: 2600 }],
		{ scrollY: 0, maxScroll: 2400, viewportHeight: VH });
	assert.ok(atTop[0] < 1);
});

test("a tall block stays fully shown while it covers the middle, which is why tall sections are split", () => {
	const tall = [{ top: -2000, bottom: 3000 }];
	for (const scrollY of [500, 1500, 2500]) {
		assert.equal(blockOpacities(tall, { scrollY, maxScroll: 6000, viewportHeight: VH })[0], 1);
	}
});

test("marks other than true are ignored", () => {
	const result = blockOpacities([{ top: 70, bottom: 300, atPageStart: "yes" }, { top: 300, bottom: 2600 }],
		{ scrollY: 0, maxScroll: 2400, viewportHeight: VH });
	assert.ok(result[0] < 1);
});

test("a page that does not scroll shows every section", () => {
	const result = blockOpacities([{ top: 0, bottom: 300 }, { top: 300, bottom: 700 }],
		{ scrollY: 0, maxScroll: 0, viewportHeight: VH });
	assert.deepEqual([...result], [1, 1]);
});

test("an empty list gives an empty result", () => {
	assert.deepEqual([...blockOpacities([], midPage)], []);
});

test("options change the fade distance and the lowest opacity", () => {
	const result = blockOpacities(layout, midPage, { fadeDistanceRatio: 0.25, minOpacity: 0.3 });
	assert.equal(result[0], 0.3);
	// 100px away with a 200px fade distance is half way: 0.3 + 0.7 * 0.5 = 0.65.
	assert.ok(Math.abs(result[2] - 0.65) < 1e-12, `got ${result[2]}`);
	assert.equal(DEFAULTS.minOpacity, 0, "defaults stay unchanged");
});

test("blockOpacities rejects bad input", () => {
	assert.throws(() => blockOpacities(null, midPage), TypeError);
	assert.throws(() => blockOpacities({}, midPage), TypeError);
	assert.throws(() => blockOpacities([null], midPage), TypeError);
	assert.throws(() => blockOpacities(layout, null), TypeError);
	assert.throws(() => blockOpacities(layout, midPage, null), TypeError);
	assert.throws(() => blockOpacities(layout, { ...midPage, viewportHeight: 0 }), RangeError);
	assert.throws(() => blockOpacities(layout, midPage, { fadeDistanceRatio: 0 }), RangeError);
	assert.throws(() => blockOpacities(layout, midPage, { minOpacity: 2 }), RangeError);
	assert.throws(() => blockOpacities([{ top: 10, bottom: 0 }], midPage), RangeError);
});

test("DEFAULTS cannot be changed", () => {
	assert.ok(Object.isFrozen(DEFAULTS));
});
