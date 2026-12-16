/*
 * zoom-dialog.js — opens a bigger image in a dialog when a small one is selected.
 *
 * Used for the profile photo (full, uncropped photo) and the QR code (big QR code).
 * Mark-up: a link with data-zoom-dialog="<dialog id>" whose href is the big image,
 * and a <dialog> with that id holding an <img> and a .zoom-close button.
 *
 * Without JavaScript (or in a browser without <dialog>) each link simply opens
 * the big image, so it still works. With it, the image opens over the page.
 * A dialog closes with its close button, the Escape key (built into <dialog>),
 * or a click anywhere outside the close button. Focus returns to the link that
 * opened it (also built into <dialog>).
 *
 * So the big image shows at once, it is downloaded and decoded in the background
 * after the page has finished loading (or sooner, when the pointer or keyboard
 * focus reaches the link). Visitors who turned on their browser's data saver
 * only get it when they hover, focus or open it.
 */
(function () {
	"use strict";

	const links = Array.from(document.querySelectorAll("a[data-zoom-dialog]"));
	if (links.length === 0) {
		return; // Nothing to zoom on this page (for example, a blog post).
	}
	if (typeof HTMLDialogElement !== "function") {
		return; // Older browser: keep the plain links to the big images.
	}

	/** True when the visitor asked the browser to save data. */
	function prefersSavingData() {
		const connection = navigator.connection;
		return Boolean(connection && connection.saveData);
	}

	/** Run task once the browser is idle (or soon, where idle callbacks are missing). */
	function whenIdle(task) {
		if (typeof window.requestIdleCallback === "function") {
			window.requestIdleCallback(task, { timeout: 2000 });
		} else {
			window.setTimeout(task, 200);
		}
	}

	/** Wire one link to its dialog. Returns the function that preloads its image. */
	function connect(link) {
		const dialogId = link.getAttribute("data-zoom-dialog");
		const dialog = document.getElementById(dialogId);
		if (!(dialog instanceof HTMLDialogElement)) {
			throw new Error(`data-zoom-dialog="${dialogId}" must name a <dialog> on the page`);
		}
		const closeButton = dialog.querySelector(".zoom-close");
		const bigImage = dialog.querySelector("img");
		if (!closeButton || !bigImage) {
			throw new Error(`#${dialogId} needs an <img> and a .zoom-close button`);
		}

		let preloadStarted = false;
		function preload() {
			if (preloadStarted) {
				return;
			}
			preloadStarted = true;
			bigImage.loading = "eager"; // The dialog's own copy now loads even while hidden.
			const loader = new Image();
			loader.src = bigImage.currentSrc || bigImage.src;
			loader.decode().catch(function (error) {
				// Not fatal: the image still loads normally when the dialog opens.
				console.warn(`Could not preload the image for #${dialogId}:`, error);
			});
		}

		// Someone about to click: start right away.
		link.addEventListener("pointerenter", preload, { once: true });
		link.addEventListener("focus", preload, { once: true });
		link.addEventListener("touchstart", preload, { once: true, passive: true });

		link.addEventListener("click", function (event) {
			// Let people open the image in a new tab with Ctrl/Cmd/Shift/Alt or the middle button.
			if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
				return;
			}
			event.preventDefault();
			preload();
			dialog.showModal();
			closeButton.focus();
		});

		// A click on the image or on the dark area around it closes the dialog.
		// Clicks on the close button are handled by its own form (method="dialog").
		dialog.addEventListener("click", function (event) {
			if (!closeButton.contains(event.target)) {
				dialog.close();
			}
		});

		return preload;
	}

	const preloaders = links.map(connect);

	function preloadAllWhenIdle() {
		if (!prefersSavingData()) {
			whenIdle(() => preloaders.forEach((preload) => preload()));
		}
	}

	if (document.readyState === "complete") {
		preloadAllWhenIdle();
	} else {
		window.addEventListener("load", preloadAllWhenIdle, { once: true });
	}
}());
