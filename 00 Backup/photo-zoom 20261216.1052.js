/*
 * photo-zoom.js — shows the full profile photo in a dialog when the portrait is selected.
 *
 * Without JavaScript (or in a browser without <dialog>) the portrait is a plain
 * link to the full photo, so it still works. With it, the photo opens over the
 * page. The dialog closes with the close button, the Escape key (built into
 * <dialog>), or a click anywhere outside the close button. Focus returns to the
 * portrait link when it closes (also built into <dialog>).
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

	link.addEventListener("click", function (event) {
		// Let people open the photo in a new tab with Ctrl/Cmd/Shift or the middle button.
		if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
			return;
		}
		event.preventDefault();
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
