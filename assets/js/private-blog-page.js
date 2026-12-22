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

	/** Make an element with plain text (textContent), so nothing in the posts can run as code. */
	function textElement(tag, text, className) {
		const element = document.createElement(tag);
		element.textContent = text;
		if (className) {
			element.className = className;
		}
		return element;
	}

	/** Show a file size in the style "1.4 MB". */
	function displaySize(bytes) {
		if (bytes < 1024) {
			return `${bytes} bytes`;
		}
		if (bytes < 1024 * 1024) {
			return `${(bytes / 1024).toFixed(0)} KB`;
		}
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	/** A data table inside a scroll box that keyboard users can reach (WCAG 2.1.1, 1.4.10). */
	function renderTable(block) {
		const box = document.createElement("div");
		box.className = "table-scroll";
		box.tabIndex = 0;
		box.setAttribute("role", "region");
		box.setAttribute("aria-label", block.caption);
		const table = document.createElement("table");
		table.append(textElement("caption", block.caption));
		const headRow = document.createElement("tr");
		for (const column of block.columns) {
			const th = textElement("th", column);
			th.scope = "col";
			headRow.append(th);
		}
		const head = document.createElement("thead");
		head.append(headRow);
		const body = document.createElement("tbody");
		for (const row of block.rows) {
			const tr = document.createElement("tr");
			row.forEach((cell, index) => {
				if (index === 0) {
					const th = textElement("th", cell);
					th.scope = "row";
					tr.append(th);
				} else {
					tr.append(textElement("td", cell));
				}
			});
			body.append(tr);
		}
		table.append(head, body);
		box.append(table);
		return box;
	}

	/** Fetch an encrypted file from private/files/ and open it with its key. */
	async function loadEncryptedFile(filePath, key) {
		const response = await fetch(`private/${filePath}`, { cache: "no-store" });
		if (!response.ok) {
			throw new Error(`could not download ${filePath} (HTTP ${response.status})`);
		}
		return window.PrivateVault.decryptFile(await response.json(), key, window.crypto.subtle);
	}

	/** Decrypt one picture and show it; the link around it opens the full-size picture. */
	async function showImage(block, image, link, figure) {
		try {
			const bytes = await loadEncryptedFile(block.path, block.key);
			const url = URL.createObjectURL(new Blob([bytes], { type: block.mediaType }));
			image.src = url; // The URL stays valid while the page is open, for the full-size link.
			link.href = url;
			figure.classList.remove("is-loading");
		} catch (error) {
			figure.classList.remove("is-loading");
			figure.classList.add("is-error");
			figure.append(textElement("p", "Sorry, this picture could not be opened. The text version below has the same content.", "form-status is-error"));
			throw error; // Keep the real error visible in the browser console.
		}
	}

	/**
	 * Pictures are decrypted only when they come near the screen, so a long post
	 * does not download every picture at once. Without IntersectionObserver, all load now.
	 */
	const imageObserver = "IntersectionObserver" in window
		? new IntersectionObserver((entries, observer) => {
			for (const entry of entries) {
				if (entry.isIntersecting) {
					observer.unobserve(entry.target);
					entry.target.startLoading();
				}
			}
		}, { rootMargin: "1200px 0px" })
		: null;

	function renderImage(block) {
		const figure = document.createElement("figure");
		figure.className = "post-image is-loading";
		const link = document.createElement("a");
		link.target = "_blank";
		link.rel = "noopener";
		link.setAttribute("aria-label", `Open full size: ${block.caption || block.alt}`);
		const image = document.createElement("img");
		image.alt = block.alt;
		image.width = block.width; // Reserves the right space before the picture is decrypted.
		image.height = block.height;
		image.decoding = "async";
		link.append(image);
		figure.append(link);
		if (block.caption) {
			figure.append(textElement("figcaption", block.caption));
		}
		figure.startLoading = () => {
			showImage(block, image, link, figure).catch((error) => console.error(error));
		};
		if (imageObserver) {
			imageObserver.observe(figure);
		} else {
			figure.startLoading();
		}
		return figure;
	}

	function renderBlock(block) {
		if (block.type === "heading") {
			return textElement("h3", block.text);
		}
		if (block.type === "paragraph") {
			return textElement("p", block.text);
		}
		if (block.type === "list") {
			const list = document.createElement("ul");
			for (const item of block.items) {
				list.append(textElement("li", item));
			}
			return list;
		}
		if (block.type === "table") {
			return renderTable(block);
		}
		if (block.type === "links") {
			const list = document.createElement("ul");
			list.className = "source-links";
			for (const item of block.items) {
				const link = textElement("a", item.text);
				link.href = item.href; // private-vault.js allows only https:// links.
				link.target = "_blank";
				link.rel = "noopener noreferrer";
				const li = document.createElement("li");
				li.append(link);
				list.append(li);
			}
			return list;
		}
		if (block.type === "image") {
			return renderImage(block);
		}
		if (block.type === "details") {
			const details = document.createElement("details");
			details.className = "post-details";
			details.append(textElement("summary", block.summary));
			for (const inner of block.blocks) {
				details.append(renderBlock(inner));
			}
			return details;
		}
		throw new Error(`unknown block type: ${block.type}`);
	}

	/** Save bytes as a file through a temporary link. */
	function saveFile(bytes, attachment) {
		const url = URL.createObjectURL(new Blob([bytes], { type: attachment.mediaType }));
		const link = document.createElement("a");
		link.href = url;
		link.download = attachment.fileName;
		document.body.append(link);
		link.click();
		link.remove();
		// Give the browser time to start saving before the temporary link is freed.
		setTimeout(() => URL.revokeObjectURL(url), 60000);
	}

	/** Fetch a locked file (opened with its own password, not a key from the posts). */
	async function loadLockedFile(filePath, password) {
		const response = await fetch(`private/${filePath}`, { cache: "no-store" });
		if (!response.ok) {
			throw new Error(`could not download ${filePath} (HTTP ${response.status})`);
		}
		return window.PrivateVault.decryptFileWithPassword(await response.json(), password, window.crypto.subtle);
	}

	/**
	 * Download one attachment. For a locked file, the typed password opens it;
	 * otherwise the key kept in the post does.
	 * @param {object} attachment from the post.
	 * @param {HTMLButtonElement} button disabled while working.
	 * @param {HTMLElement} statusLine a polite live region for progress and errors.
	 * @param {HTMLInputElement|null} passwordInput the file password field, or null when not locked.
	 */
	async function downloadAttachment(attachment, button, statusLine, passwordInput) {
		const setStatus = (text, isError) => {
			statusLine.textContent = text;
			statusLine.className = `form-status ${isError ? "is-error" : "is-ok"}`;
		};
		if (passwordInput) {
			if (passwordInput.value === "") {
				setStatus("Please type the password for this file.", true);
				passwordInput.setAttribute("aria-invalid", "true");
				passwordInput.focus();
				return;
			}
			passwordInput.setAttribute("aria-invalid", "false");
		}
		button.disabled = true;
		setStatus("Preparing the download…", false);
		try {
			const bytes = passwordInput
				? await loadLockedFile(attachment.path, String(passwordInput.value))
				: await loadEncryptedFile(attachment.path, attachment.key);
			saveFile(bytes, attachment);
			if (passwordInput) {
				passwordInput.value = ""; // The password is not kept.
			}
			setStatus(`Downloaded ${attachment.fileName}.`, false);
		} catch (error) {
			if (passwordInput && error instanceof window.PrivateVault.WrongPasswordError) {
				setStatus("That password is not right. Please try again.", true);
				passwordInput.setAttribute("aria-invalid", "true");
				passwordInput.select();
				return;
			}
			setStatus("Sorry, the file could not be downloaded. Please try again later.", true);
			throw error; // Keep the real error visible in the browser console.
		} finally {
			button.disabled = false;
		}
	}

	let fieldCount = 0;

	/** A labelled password field and button for a file locked with its own password. */
	function renderLockedAttachment(attachment, item, details, statusLine) {
		fieldCount += 1;
		const fieldId = `file-password-${fieldCount}`;
		const statusId = `file-status-${fieldCount}`;
		statusLine.id = statusId;
		const form = document.createElement("form");
		form.className = "form unlock-form file-unlock";
		form.noValidate = true;
		form.append(textElement("p", "This file has its own password."));
		const field = document.createElement("div");
		field.className = "field";
		const label = textElement("label", "File password");
		label.htmlFor = fieldId;
		const input = document.createElement("input");
		input.id = fieldId;
		input.type = "password";
		input.autocomplete = "off";
		input.required = true;
		input.setAttribute("aria-describedby", statusId);
		field.append(label, input);
		const button = textElement("button", `Download ${attachment.label}`, "button");
		button.type = "submit";
		form.append(field, button, statusLine);
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			downloadAttachment(attachment, button, statusLine, input).catch((error) => console.error(error));
		});
		item.append(details, form);
	}

	function renderAttachments(attachments) {
		const section = document.createElement("section");
		section.className = "attachments";
		section.append(textElement("h3", "Download"));
		const list = document.createElement("ul");
		for (const attachment of attachments) {
			const item = document.createElement("li");
			const details = textElement("p", `${attachment.fileName} · ${displaySize(attachment.bytes)}`, "meta");
			const statusLine = textElement("p", "", "form-status is-ok");
			statusLine.setAttribute("role", "status");
			statusLine.setAttribute("aria-live", "polite");
			if (attachment.locked) {
				renderLockedAttachment(attachment, item, details, statusLine);
			} else {
				const button = textElement("button", `Download ${attachment.label}`, "button");
				button.type = "button";
				button.addEventListener("click", () => {
					downloadAttachment(attachment, button, statusLine, null).catch((error) => console.error(error));
				});
				item.append(button, details, statusLine);
			}
			list.append(item);
		}
		section.append(list);
		return section;
	}

	/** Build the posts with textContent only, so nothing in them can run as code. */
	function renderPosts(posts) {
		const fragment = document.createDocumentFragment();
		if (posts.length === 0) {
			fragment.append(textElement("p", "There are no private notes yet."));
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
			article.append(meta, textElement("h2", post.title));
			for (const text of post.paragraphs || []) {
				article.append(textElement("p", text));
			}
			for (const block of post.blocks || []) {
				article.append(renderBlock(block));
			}
			if (post.attachments) {
				article.append(renderAttachments(post.attachments));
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
