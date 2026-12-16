/*
 * scroll-fade-page.js — connects the page content to the pure logic in scroll-fade.js.
 *
 * Finds the blocks of content to fade (heading areas, cards, job entries…),
 * reads where each one is on screen, asks ScrollFade for the opacities and
 * writes them as inline styles. Updates at most once per animation frame.
 * Section backgrounds stay solid; only the content inside them fades.
 *
 * It does nothing when the visitor has asked for reduced motion, so for them
 * (and for anyone without JavaScript) everything stays fully shown.
 * Requires scroll-fade.js to be loaded first.
 */
(function () {
	"use strict";

	if (!window.ScrollFade) {
		throw new Error("scroll-fade.js must be loaded before scroll-fade-page.js");
	}

	/**
	 * What fades on its own. Small sections fade whole; tall sections fade
	 * piece by piece (their heading area, then each card, job or post).
	 */
	const BLOCK_SELECTOR = [
		"main > .hero .hero-grid > *",
		"main > .career",
		"main .section-head",
		"main .card",
		"main .job",
		"main .post-card",
		"main .about-grid > *",
		"main .contact-grid > *"
	].join(", ");

	const blocks = Array.from(document.querySelectorAll(BLOCK_SELECTOR));
	if (blocks.length === 0) {
		return; // Nothing to fade on this page.
	}
	const allSections = Array.from(document.querySelectorAll("main > section"));
	const firstSection = allSections[0];
	const lastSection = allSections[allSections.length - 1];
	// Fixed per block, so work it out once: is it in the first or the last section?
	const blockEnds = Object.freeze(blocks.map((block) => Object.freeze({
		atPageStart: firstSection !== undefined && firstSection.contains(block),
		atPageEnd: lastSection !== undefined && lastSection.contains(block)
	})));

	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
	let frameRequested = false;

	/** Read the current block positions and screen size from the page. */
	function readLayout() {
		const viewportHeight = window.innerHeight;
		const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
		const boxes = blocks.map((block, index) => {
			const rect = block.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom, ...blockEnds[index] };
		});
		return { boxes, viewport: { scrollY: window.scrollY, maxScroll, viewportHeight } };
	}

	/** Write one opacity per block (rounded so the browser skips tiny changes). */
	function apply() {
		frameRequested = false;
		const layout = readLayout();
		const opacities = window.ScrollFade.blockOpacities(layout.boxes, layout.viewport);
		blocks.forEach((block, index) => {
			block.style.opacity = opacities[index].toFixed(3);
		});
	}

	function requestUpdate() {
		if (!frameRequested) {
			frameRequested = true;
			window.requestAnimationFrame(apply);
		}
	}

	/** Turn the effect on or off to follow the visitor's motion setting. */
	function start() {
		document.documentElement.classList.add("scroll-fade");
		blocks.forEach((block) => block.classList.add("fade-block"));
		window.addEventListener("scroll", requestUpdate, { passive: true });
		window.addEventListener("resize", requestUpdate);
		requestUpdate();
	}

	function stop() {
		document.documentElement.classList.remove("scroll-fade");
		window.removeEventListener("scroll", requestUpdate);
		window.removeEventListener("resize", requestUpdate);
		blocks.forEach((block) => {
			block.classList.remove("fade-block");
			block.style.removeProperty("opacity");
		});
	}

	reducedMotion.addEventListener("change", (event) => (event.matches ? stop() : start()));
	if (!reducedMotion.matches) {
		start();
	}
}());
