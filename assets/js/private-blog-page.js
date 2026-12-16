/*
 * private-blog-page.js — connects blog/private.html to the pure logic in private-vault.js.
 *
 * On "Unlock" it downloads the encrypted posts, decrypts them in this browser
 * with the typed password, and shows them as plain text. The password is never
 * stored and never sent over the network. Requires private-vault.js to be loaded first.
 */
(function () {
	"use strict";

	const form = document.getElementById("unlock-form");
	if (!form) {
		return; // Not the private notes page.
	}
	if (!window.PrivateVault) {
		throw new Error("private-vault.js must be loaded before private-blog-page.js");
	}

	const VAULT_URL = "private/posts.enc.json";
	const input = form.elements.namedItem("password");
	const button = form.querySelector("button[type=submit]");
	const status = document.getElementById("unlock-status");
	const output = document.getElementById("private-posts");

	function setStatus(text, kind) {
		status.textContent = text;
		status.className = `form-status ${kind === "error" ? "is-error" : "is-ok"}`;
	}

	/** Format "2026-12-16" as "16 Dec 2026", the style used on the other posts. */
	function displayDate(isoDate) {
		return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-GB", {
			day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
		});
	}

	/** Build the posts with textContent only, so nothing in them can run as code. */
	function renderPosts(posts) {
		const fragment = document.createDocumentFragment();
		if (posts.length === 0) {
			const empty = document.createElement("p");
			empty.textContent = "There are no private notes yet.";
			fragment.append(empty);
		}
		for (const post of posts) {
			const article = document.createElement("article");
			article.className = "private-post";
			const meta = document.createElement("p");
			meta.className = "meta";
			const time = document.createElement("time");
			time.dateTime = post.date;
			time.textContent = displayDate(post.date);
			meta.append(time);
			const heading = document.createElement("h2");
			heading.textContent = post.title;
			article.append(meta, heading);
			for (const text of post.paragraphs) {
				const paragraph = document.createElement("p");
				paragraph.textContent = text;
				article.append(paragraph);
			}
			fragment.append(article);
		}
		output.replaceChildren(fragment);
	}

	async function loadVault() {
		const response = await fetch(VAULT_URL, { cache: "no-store" });
		if (!response.ok) {
			throw new Error(`could not download the encrypted notes (HTTP ${response.status})`);
		}
		return response.json();
	}

	form.addEventListener("submit", async function (event) {
		event.preventDefault();
		const password = String(input.value);
		if (password === "") {
			setStatus("Please type the password.", "error");
			input.setAttribute("aria-invalid", "true");
			input.focus();
			return;
		}
		input.setAttribute("aria-invalid", "false");
		button.disabled = true;
		setStatus("Unlocking…", "ok");
		try {
			const payload = await window.PrivateVault.decryptVault(await loadVault(), password, window.crypto.subtle);
			renderPosts(payload.posts);
			input.value = "";
			form.hidden = true;
			output.hidden = false;
			const firstHeading = output.querySelector("h2");
			if (firstHeading) {
				firstHeading.tabIndex = -1;
				firstHeading.focus();
			}
		} catch (error) {
			if (error instanceof window.PrivateVault.WrongPasswordError) {
				setStatus("That password is not right. Please try again.", "error");
				input.setAttribute("aria-invalid", "true");
				input.select();
			} else {
				setStatus("Sorry, the notes could not be opened. Please try again later.", "error");
				throw error; // Keep the real error visible in the browser console.
			}
		} finally {
			button.disabled = false;
		}
	});
}());
