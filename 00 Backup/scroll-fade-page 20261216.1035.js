/*
 * scroll-fade-page.js — connects the page sections to the pure logic in scroll-fade.js.
 *
 * Reads where each section is on screen, asks ScrollFade for the opacities,
 * and writes them as inline styles. Updates at most once per animation frame.
 *
 * It does nothing when the visitor has asked for reduced motion, so for them
 * (and for anyone without JavaScript) every section stays fully shown.
 * Requires scroll-fade.js to be loaded first.
 */
(function () {
	"use strict";

	if (!window.ScrollFade) {
		throw new Error("scroll-fade.js must be loaded before scroll-fade-page.js");
	}

	const sections = Array.from(document.querySelectorAll("main > section"));
	if (sections.length === 0) {
		return; // Nothing to fade on this page.
	}

	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
	let frameRequested = false;

	/** Read the current section positions and screen size from the page. */
	function readLayout() {
		const viewportHeight = window.innerHeight;
		const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
		const boxes = sections.map((section) => {
			const rect = section.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom };
		});
		return { boxes, viewport: { scrollY: window.scrollY, maxScroll, viewportHeight } };
	}

	/** Write one opacity per section (rounded so the browser skips tiny changes). */
	function apply() {
		frameRequested = false;
		const layout = readLayout();
		const opacities = window.ScrollFade.sectionOpacities(layout.boxes, layout.viewport);
		sections.forEach((section, index) => {
			section.style.opacity = opacities[index].toFixed(3);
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
		window.addEventListener("scroll", requestUpdate, { passive: true });
		window.addEventListener("resize", requestUpdate);
		requestUpdate();
	}

	function stop() {
		document.documentElement.classList.remove("scroll-fade");
		window.removeEventListener("scroll", requestUpdate);
		window.removeEventListener("resize", requestUpdate);
		sections.forEach((section) => section.style.removeProperty("opacity"));
	}

	reducedMotion.addEventListener("change", (event) => (event.matches ? stop() : start()));
	if (!reducedMotion.matches) {
		start();
	}
}());
