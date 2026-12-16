/*
 * photo-zoom.js — shows the full profile photo in a dialog when the portrait is selected.
 *
 * Without JavaScript (or in a browser without <dialog>) the portrait is a plain
 * link to the full photo, so it still works. With it, the photo opens over the
 * page. The dialog closes with the close button, the Escape key (built into
 * <dialog>), or a click anywhere outside the close button. Focus returns to the
 * portrait link when it closes (also built into <dialog>).
 *
 * So the photo shows at once when opened, it is downloaded and decoded in the
 * background after the page has finished loading (or sooner, when the pointer
 * or keyboard focus reaches the portrait). Visitors who turned on their
 * browser's data saver only get it when they hover, focus or open it.
 */
(function () {
	"use strict";

	const link = document.querySelector(".portrait-link");
	const dialog = document.getElementById("photo-dialog");
	if (!link || !dialog) {
		return; // This page has no portrait to zoom (for example, a blog post).
	}
	if (typeof dialog.showModal !== "function") {
		return; // Older browser: keep the plain link to the full photo.
	}

	const closeButton = dialog.querySelector(".photo-close");
	if (!closeButton) {
		throw new Error("photo-dialog needs a .photo-close button");
	}
	const fullPhoto = dialog.querySelector("img");
	if (!fullPhoto) {
		throw new Error("photo-dialog needs an <img> for the full photo");
	}

	let preloadStarted = false;

	/** Download and decode the full photo once, so opening the dialog shows it at once. */
	function preloadFullPhoto() {
		if (preloadStarted) {
			return;
		}
		preloadStarted = true;
		fullPhoto.loading = "eager"; // The dialog's own copy now loads even while hidden.
		const loader = new Image();
		loader.src = fullPhoto.currentSrc || fullPhoto.src;
		loader.decode().catch(function (error) {
			// Not fatal: the photo still loads normally when the dialog opens.
			console.warn("Could not preload the full photo:", error);
		});
	}

	/** True when the visitor asked the browser to save data. */
	function prefersSavingData() {
		const connection = navigator.connection;
		return Boolean(connection && connection.saveData);
	}

	/** Start the background download when the browser is idle after the page has loaded. */
	function preloadWhenIdle() {
		if (prefersSavingData()) {
			return;
		}
		if (typeof window.requestIdleCallback === "function") {
			window.requestIdleCallback(preloadFullPhoto, { timeout: 2000 });
		} else {
			window.setTimeout(preloadFullPhoto, 200);
		}
	}

	if (document.readyState === "complete") {
		preloadWhenIdle();
	} else {
		window.addEventListener("load", preloadWhenIdle, { once: true });
	}
	// Someone about to click: start right away.
	link.addEventListener("pointerenter", preloadFullPhoto, { once: true });
	link.addEventListener("focus", preloadFullPhoto, { once: true });
	link.addEventListener("touchstart", preloadFullPhoto, { once: true, passive: true });

	link.addEventListener("click", function (event) {
		// Let people open the photo in a new tab with Ctrl/Cmd/Shift or the middle button.
		if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
			return;
		}
		event.preventDefault();
		preloadFullPhoto();
		dialog.showModal();
		closeButton.focus();
	});

	// A click on the photo or on the dark area around it closes the dialog.
	// Clicks on the close button are handled by its own form (method="dialog").
	dialog.addEventListener("click", function (event) {
		if (!closeButton.contains(event.target)) {
			dialog.close();
		}
	});
}());
