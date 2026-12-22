/*
 * analytics-page.js — asks for consent, then counts section visits with Google Analytics.
 *
 * - Nothing is loaded from Google, and no cookie is set, until the visitor accepts.
 * - The choice is kept in this browser (local storage). The "Cookie choices" button
 *   in the footer opens the message again, so the visitor can change it at any time.
 * - Changing from accept to refuse deletes the Google Analytics cookies and reloads
 *   the page, so the Google script is gone as well.
 * - Each <section data-track="name"> is counted once per page load, after it has been
 *   in view for one second. Only the section's name is added; form fields are never read.
 * - The private notes page does not load this script. Keep it that way.
 *
 * Requires analytics.js (window.SiteAnalytics) first.
 */
(function () {
	"use strict";

	const core = window.SiteAnalytics;
	if (!core) {
		throw new Error("analytics.js must be loaded before analytics-page.js");
	}
	const notice = document.getElementById("consent");
	const reopenButton = document.getElementById("consent-open");
	if (!notice || !reopenButton) {
		throw new Error("The page needs the #consent message and the #consent-open button");
	}

	const STORAGE_KEY = "analytics-consent";
	let analyticsStarted = false;

	/** Local storage can be switched off. Say so in the console and ask again on the next page. */
	function readChoice() {
		try {
			return core.parseChoice(window.localStorage.getItem(STORAGE_KEY));
		} catch (error) {
			console.warn("Cookie choice cannot be read from local storage:", error);
			return null;
		}
	}

	function saveChoice(choice) {
		try {
			window.localStorage.setItem(STORAGE_KEY, choice);
		} catch (error) {
			console.warn("Cookie choice cannot be saved to local storage:", error);
		}
	}

	/** Google's command queue. It must receive the "arguments" object itself, not an array. */
	function gtag() {
		window.dataLayer.push(arguments);
	}

	/** Load the Google script. Called only after the visitor has accepted. */
	function loadGoogleTag() {
		window.dataLayer = window.dataLayer || [];
		gtag("consent", "default", core.CONSENT_SETTINGS);
		gtag("js", new Date());
		gtag("config", core.MEASUREMENT_ID, core.CONFIG_SETTINGS);
		const script = document.createElement("script");
		script.async = true;
		script.src = `https://www.googletagmanager.com/gtag/js?id=${core.MEASUREMENT_ID}`;
		script.addEventListener("error", () => {
			console.warn("Google Analytics could not be loaded (blocked or offline). Visits are not counted.");
		});
		document.head.append(script);
	}

	/** Watch the sections and send one event for each that stays in view long enough. */
	function watchSections() {
		const waiting = new Map(Array.from(
			document.querySelectorAll("section[data-track]"),
			(section) => [section.getAttribute("data-track"), section]
		));
		const timers = new Map();
		let frameRequested = false;

		function record(name) {
			timers.delete(name);
			waiting.delete(name);
			const event = core.sectionEvent(name);
			gtag("event", event.name, event.parameters);
		}

		/** Start a timer for each section that came into view; stop it for each that left. */
		function update() {
			frameRequested = false;
			const boxes = Array.from(waiting, ([name, section]) => {
				const rect = section.getBoundingClientRect();
				return { name, top: rect.top, bottom: rect.bottom };
			});
			const inView = document.hidden || window.innerHeight === 0
				? []
				: core.sectionsInView(boxes, window.innerHeight);
			for (const [name, timer] of timers) {
				if (!inView.includes(name)) {
					window.clearTimeout(timer);
					timers.delete(name);
				}
			}
			for (const name of inView) {
				if (!timers.has(name)) {
					timers.set(name, window.setTimeout(record, core.DWELL_MILLISECONDS, name));
				}
			}
		}

		function requestUpdate() {
			if (!frameRequested && waiting.size > 0) {
				frameRequested = true;
				window.requestAnimationFrame(update);
			}
		}

		window.addEventListener("scroll", requestUpdate, { passive: true });
		window.addEventListener("resize", requestUpdate);
		// Not through requestAnimationFrame: a hidden tab gets no frames, and its timers must stop.
		document.addEventListener("visibilitychange", update);
		update();
	}

	function startAnalytics() {
		if (analyticsStarted || !core.isLiveHost(window.location.hostname)) {
			return;
		}
		analyticsStarted = true;
		loadGoogleTag();
		watchSections();
	}

	/** Delete the Google Analytics cookies under every domain they may have been saved for. */
	function deleteAnalyticsCookies() {
		for (const name of core.analyticsCookieNames(document.cookie)) {
			document.cookie = `${name}=; Max-Age=0; path=/`;
			for (const domain of core.cookieDomains(window.location.hostname)) {
				document.cookie = `${name}=; Max-Age=0; path=/; domain=${domain}`;
			}
		}
	}

	function stopAnalytics() {
		window[`ga-disable-${core.MEASUREMENT_ID}`] = true; // Google's own "off" switch, for the moment before the reload.
		deleteAnalyticsCookies();
		if (analyticsStarted) {
			window.location.reload();
		}
	}

	function choose(choice) {
		saveChoice(choice);
		const hadFocus = notice.contains(document.activeElement);
		notice.hidden = true;
		if (hadFocus && notice.hasAttribute("data-reopened")) {
			reopenButton.focus(); // Back to where the visitor opened the message.
		}
		notice.removeAttribute("data-reopened");
		if (choice === core.CHOICES.ACCEPTED) {
			startAnalytics();
		} else {
			stopAnalytics();
		}
	}

	notice.addEventListener("click", function (event) {
		const button = event.target.closest("[data-consent]");
		if (!button) {
			return;
		}
		const choice = core.parseChoice(button.getAttribute("data-consent"));
		if (choice === null) {
			throw new Error("Consent button has an unknown data-consent value");
		}
		choose(choice);
	});

	reopenButton.addEventListener("click", function () {
		notice.hidden = false;
		notice.setAttribute("data-reopened", "");
		notice.focus();
	});
	reopenButton.hidden = false; // Only useful with JavaScript, so it stays hidden without it.

	const savedChoice = readChoice();
	if (savedChoice === core.CHOICES.ACCEPTED) {
		startAnalytics();
	} else if (savedChoice === core.CHOICES.REFUSED) {
		deleteAnalyticsCookies(); // Clears anything Google wrote while the page was closing.
	} else {
		notice.hidden = false;
	}
}());
