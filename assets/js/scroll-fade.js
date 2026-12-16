/*
 * scroll-fade.js — pure logic for the "fade in as it reaches the middle" effect.
 *
 * As the visitor scrolls, each page section is fully shown while it covers the
 * "focus line" (the middle of the screen) and turns more transparent the
 * further it is from that line.
 *
 * Near the very top and very bottom of the page the focus line slides up to the
 * top edge or down to the bottom edge of the screen. Without that, a short first
 * or last section could never reach the middle and would stay faded.
 *
 * Every function here is pure: no DOM access, no side effects, frozen results.
 * Works in the browser (window.ScrollFade) and in Node.js (module.exports)
 * so it can be unit tested with the built-in "node:test" runner.
 */
(function (root, factory) {
	"use strict";
	const api = factory();
	if (typeof module === "object" && module !== null && module.exports) {
		module.exports = api;
	} else {
		root.ScrollFade = api;
	}
}(typeof self !== "undefined" ? self : this, function () {
	"use strict";

	/**
	 * Default settings.
	 * fadeDistanceRatio: how far from the focus line (as a share of the screen
	 *   height) a section must be to become fully transparent.
	 * minOpacity: the most transparent a section can get (0 = fully transparent).
	 */
	const DEFAULTS = Object.freeze({ fadeDistanceRatio: 0.5, minOpacity: 0 });

	/** Throw a TypeError unless value is a finite number. */
	function requireFiniteNumber(value, name) {
		if (typeof value !== "number" || !Number.isFinite(value)) {
			throw new TypeError(`${name} must be a finite number, got ${String(value)}`);
		}
	}

	/** Throw a RangeError unless value is greater than zero. */
	function requirePositive(value, name) {
		requireFiniteNumber(value, name);
		if (value <= 0) {
			throw new RangeError(`${name} must be greater than 0, got ${value}`);
		}
	}

	/** Throw a RangeError unless value is zero or more. */
	function requireNonNegative(value, name) {
		requireFiniteNumber(value, name);
		if (value < 0) {
			throw new RangeError(`${name} must be 0 or more, got ${value}`);
		}
	}

	/** Throw a RangeError unless value is from 0 to 1. */
	function requireUnitInterval(value, name) {
		requireFiniteNumber(value, name);
		if (value < 0 || value > 1) {
			throw new RangeError(`${name} must be from 0 to 1, got ${value}`);
		}
	}

	/** Keep value between low and high. */
	function clamp(value, low, high) {
		return Math.min(high, Math.max(low, value));
	}

	/**
	 * Where the focus line sits, in pixels from the top of the screen.
	 * @param {number} scrollY how far the page is scrolled (0 or more; values past maxScroll are clamped, as on iOS bounce).
	 * @param {number} maxScroll the largest possible scrollY (0 or more).
	 * @param {number} viewportHeight screen height in pixels (more than 0).
	 * @returns {number} 0 at the very top, half the screen in the middle of the page,
	 *   and the full screen height at the very bottom.
	 */
	function focusLine(scrollY, maxScroll, viewportHeight) {
		requireFiniteNumber(scrollY, "scrollY");
		requireNonNegative(maxScroll, "maxScroll");
		requirePositive(viewportHeight, "viewportHeight");

		const middle = viewportHeight / 2;
		if (maxScroll === 0) {
			return middle; // Page does not scroll; callers show everything anyway.
		}
		const y = clamp(scrollY, 0, maxScroll);
		// The slide zone is half a screen, or half the page's scroll range if that is shorter,
		// so the top and bottom zones never overlap.
		const zone = Math.min(middle, maxScroll / 2);
		if (y < zone) {
			return middle * (y / zone);
		}
		if (y > maxScroll - zone) {
			return middle + middle * ((y - (maxScroll - zone)) / zone);
		}
		return middle;
	}

	/**
	 * Distance in pixels from a line to a section; 0 when the line crosses it.
	 * @param {number} top section top, relative to the screen top.
	 * @param {number} bottom section bottom, relative to the screen top (not above top).
	 * @param {number} line the focus line, relative to the screen top.
	 * @returns {number} 0 or more.
	 */
	function distanceFromLine(top, bottom, line) {
		requireFiniteNumber(top, "top");
		requireFiniteNumber(bottom, "bottom");
		requireFiniteNumber(line, "line");
		if (bottom < top) {
			throw new RangeError(`bottom (${bottom}) must not be above top (${top})`);
		}
		if (line < top) {
			return top - line;
		}
		if (line > bottom) {
			return line - bottom;
		}
		return 0;
	}

	/**
	 * Opacity for a section that is a given distance from the focus line.
	 * Uses a smooth ease (smoothstep) so the change feels gentle at both ends.
	 * @param {number} distance pixels from the focus line (0 or more).
	 * @param {number} fadeDistance pixels at which the section reaches minOpacity (more than 0).
	 * @param {number} [minOpacity=DEFAULTS.minOpacity] lowest opacity, from 0 to 1.
	 * @returns {number} opacity from minOpacity to 1.
	 */
	function opacityForDistance(distance, fadeDistance, minOpacity = DEFAULTS.minOpacity) {
		requireNonNegative(distance, "distance");
		requirePositive(fadeDistance, "fadeDistance");
		requireUnitInterval(minOpacity, "minOpacity");
		const t = clamp(distance / fadeDistance, 0, 1);
		// Return the end values exactly, so floating-point rounding cannot leave
		// a section at 0.9999… or 0.30000000000000004.
		if (t === 0) {
			return 1;
		}
		if (t === 1) {
			return minOpacity;
		}
		const eased = t * t * (3 - 2 * t);
		return minOpacity + (1 - minOpacity) * (1 - eased);
	}

	/**
	 * Opacity for every section at the current scroll position.
	 * @param {ReadonlyArray<{top: number, bottom: number}>} sections positions relative to the screen top.
	 * @param {{scrollY: number, maxScroll: number, viewportHeight: number}} viewport
	 * @param {{fadeDistanceRatio?: number, minOpacity?: number}} [options]
	 * @returns {ReadonlyArray<number>} one opacity per section, in the same order.
	 * @throws {TypeError} when sections is not an array or an entry is not an object.
	 */
	function sectionOpacities(sections, viewport, options = {}) {
		if (!Array.isArray(sections)) {
			throw new TypeError("sections must be an array of {top, bottom}");
		}
		if (viewport === null || typeof viewport !== "object") {
			throw new TypeError("viewport must be an object with scrollY, maxScroll and viewportHeight");
		}
		if (options === null || typeof options !== "object") {
			throw new TypeError("options must be an object");
		}
		const settings = { ...DEFAULTS, ...options };
		requirePositive(settings.fadeDistanceRatio, "fadeDistanceRatio");
		requireUnitInterval(settings.minOpacity, "minOpacity");

		const line = focusLine(viewport.scrollY, viewport.maxScroll, viewport.viewportHeight);
		const pageScrolls = viewport.maxScroll > 0;
		const fadeDistance = viewport.viewportHeight * settings.fadeDistanceRatio;
		// The first section owns everything above it (such as the site header) and the last
		// section owns everything below it (such as the footer), so they are fully shown at
		// the very top and very bottom of the page.
		const scrolled = clamp(viewport.scrollY, 0, viewport.maxScroll);
		const pageTop = -scrolled;
		const pageBottom = viewport.maxScroll + viewport.viewportHeight - scrolled;
		const lastIndex = sections.length - 1;

		return Object.freeze(sections.map((section, index) => {
			if (section === null || typeof section !== "object") {
				throw new TypeError(`sections[${index}] must be an object with top and bottom`);
			}
			requireFiniteNumber(section.top, `sections[${index}].top`);
			requireFiniteNumber(section.bottom, `sections[${index}].bottom`);
			if (section.bottom < section.top) {
				throw new RangeError(`sections[${index}].bottom must not be above its top`);
			}
			const top = index === 0 ? Math.min(section.top, pageTop) : section.top;
			const bottom = index === lastIndex ? Math.max(section.bottom, pageBottom) : section.bottom;
			const distance = distanceFromLine(top, bottom, line);
			// A page that does not scroll shows everything: there is nothing to scroll into focus.
			return pageScrolls ? opacityForDistance(distance, fadeDistance, settings.minOpacity) : 1;
		}));
	}

	return Object.freeze({ DEFAULTS, focusLine, distanceFromLine, opacityForDistance, sectionOpacities });
}));
