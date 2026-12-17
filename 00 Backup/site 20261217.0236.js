/*
 * site.js — connects the contact form on the page to the pure logic in contact.js.
 *
 * On "Open in my mail app" it checks the fields, shows clear messages next to
 * any field that needs fixing, and otherwise opens the visitor's mail app
 * with the message filled in. Requires contact.js to be loaded first.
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
	function showErrors(errors) {
		for (const key of fieldNames) {
			const input = form.elements.namedItem(key);
			const note = document.getElementById(`${key}-error`);
			const text = errors[key] || "";
			input.setAttribute("aria-invalid", text ? "true" : "false");
			note.textContent = text;
		}
	}

	function setStatus(text, kind) {
		status.textContent = text;
		status.className = `form-status ${kind === "error" ? "is-error" : "is-ok"}`;
	}

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		const fields = readFields();
		const check = window.ContactForm.validateContactFields(fields);
		showErrors(check.errors);

		if (!check.valid) {
			setStatus("Please fix the highlighted fields.", "error");
			const firstBad = fieldNames.find((key) => check.errors[key]);
			form.elements.namedItem(firstBad).focus();
			return;
		}

		try {
			const link = window.ContactForm.buildMailtoLink(fields, recipient);
			setStatus("Opening your mail app. Press Send there to deliver the message.", "ok");
			window.location.href = link;
		} catch (error) {
			setStatus("Could not open your mail app. Please email " + recipient + " directly.", "error");
			throw error; // Keep the real error visible in the browser console.
		}
	});
}());
