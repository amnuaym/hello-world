/*
 * site.js — connects the contact form on the page to the pure logic in contact.js.
 *
 * On "Open in my mail app" it checks the fields, shows clear messages next to
 * any field that needs fixing, and otherwise opens the visitor's mail app
 * with the message filled in. Messages follow the language switch (English or Thai):
 * when the visitor switches language, any message on screen is shown again in the new language.
 * Requires contact.js to be loaded first; uses i18n-page.js (window.SiteI18n) when present.
 */
(function () {
	"use strict";

	const form = document.getElementById("contact-form");
	if (!form) {
		return; // This page has no contact form (for example, a blog post).
	}
	if (!window.ContactForm) {
		throw new Error("contact.js must be loaded before site.js");
	}

	const recipient = form.getAttribute("data-recipient") || "";
	const status = document.getElementById("form-status");
	const fieldNames = ["name", "email", "subject", "message"];

	/** What is on screen now, so it can be shown again after a language switch. */
	let lastCheck = null;
	let lastStatus = null;

	/** Text in the visitor's language: Thai from i18n-th.js, or the English given here. */
	function localText(key, english, values) {
		const i18n = window.SiteI18n;
		const core = window.SiteI18nCore;
		if (!i18n || !core) {
			return english; // Language scripts not on this page: English only.
		}
		if (i18n.getLanguage() === core.DEFAULT_LANGUAGE) {
			return english;
		}
		return core.formatText(i18n.text(key, english), values || {});
	}

	/** Read the current values from the form (strings only). */
	function readFields() {
		return {
			name: String(form.elements.namedItem("name").value),
			email: String(form.elements.namedItem("email").value),
			subject: String(form.elements.namedItem("subject").value),
			message: String(form.elements.namedItem("message").value)
		};
	}

	/** Show or clear the error text and the aria-invalid flag for each field. */
	function showErrors(check) {
		for (const key of fieldNames) {
			const input = form.elements.namedItem(key);
			const note = document.getElementById(`${key}-error`);
			const english = check.errors[key] || "";
			const code = check.codes[key];
			const text = english === ""
				? ""
				: localText(`form.error.${key}.${code}`, english, { limit: window.ContactForm.LIMITS[key] });
			input.setAttribute("aria-invalid", english ? "true" : "false");
			note.textContent = text;
		}
	}

	/**
	 * @param {"fix"|"opening"|"failed"} which  the status message to show
	 * @param {"ok"|"error"} kind
	 */
	function setStatus(which, kind) {
		const english = {
			fix: "Please fix the highlighted fields.",
			opening: "Opening your mail app. Press Send there to deliver the message.",
			failed: "Could not open your mail app. Please email " + recipient + " directly."
		}[which];
		if (english === undefined) {
			throw new RangeError(`unknown status message: ${which}`);
		}
		status.textContent = localText(`form.status.${which}`, english, { recipient });
		status.className = `form-status ${kind === "error" ? "is-error" : "is-ok"}`;
		lastStatus = Object.freeze({ which, kind });
	}

	document.addEventListener("site:languagechange", function () {
		if (lastCheck) {
			showErrors(lastCheck);
		}
		if (lastStatus) {
			setStatus(lastStatus.which, lastStatus.kind);
		}
	});

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		const fields = readFields();
		const check = window.ContactForm.validateContactFields(fields);
		lastCheck = check;
		showErrors(check);

		if (!check.valid) {
			setStatus("fix", "error");
			const firstBad = fieldNames.find((key) => check.errors[key]);
			form.elements.namedItem(firstBad).focus();
			return;
		}

		try {
			const link = window.ContactForm.buildMailtoLink(fields, recipient);
			setStatus("opening", "ok");
			window.location.href = link;
		} catch (error) {
			setStatus("failed", "error");
			throw error; // Keep the real error visible in the browser console.
		}
	});
}());
