# hello-world: Amnuay's personal website

Welcome! This repository holds my personal website: a home page with my portfolio, work experience, education, volunteering, blog, about and contact sections, plus blog posts. It keeps growing over time, so some parts are still a work in progress.

- **Live site:** https://www.amnuay.net
- **Source code:** <https://github.com/amnuaym/hello-world>

---

## Contents

1. [What is in this repository](#what-is-in-this-repository)
2. [How the site is published](#how-the-site-is-published)
3. [Working on the site](#working-on-the-site)
4. [Visitor statistics (Google Analytics)](#visitor-statistics-google-analytics)
5. [Website design notes](#website-design-notes)
   - [Responsive Web Design (RWD)](#responsive-web-design-rwd)
   - [HTML5 and meaningful structure](#html5-and-meaningful-structure)
   - [Usability](#usability)
   - [Accessibility](#accessibility)
   - [Speed and performance](#speed-and-performance)
6. [Design checklist before each change](#design-checklist-before-each-change)
7. [Credits and licenses](#credits-and-licenses)

---

## What is in this repository

| Path | What it is |
| --- | --- |
| `index.html` | The home page: Intro, career path, Portfolio, Work Experience, Education, Volunteering, Blog, About and Contact sections. |
| `blog/` | Blog posts, each with its sources listed at the end. |
| `assets/css/site.css` | The site's styles (Cascading Style Sheets, CSS). Colours and font weights are set once at the top. `main.css` and `assets/sass/` are the old template styles, kept but no longer used. |
| `assets/js/contact.js`, `assets/js/site.js` | Scripts (JavaScript) for the contact form: it opens the visitor's mail app with the message filled in. |
| `assets/js/i18n.js`, `assets/js/i18n-th.js`, `assets/js/i18n-page.js` | English / Thai (ไทย) switch at the top right of the page. `i18n.js` holds the pure logic, `i18n-th.js` holds all Thai text, and `i18n-page.js` swaps the text on the page. English is written in the HTML and every visit starts in English. The blog stays English only. |
| `assets/js/zoom-dialog.js` | Opens the full profile photo and the big QR code in a dialog. Without JavaScript they are plain links. |
| `blog/private.html`, `blog/private/posts.enc.json`, `assets/js/private-vault.js`, `assets/js/private-blog-page.js` | Private notes. The posts are stored encrypted and are decrypted in the visitor's browser with the password, which is never sent or stored. |
| `tools/encrypt-private-blog.js` | Encrypts the private posts: `node tools/encrypt-private-blog.js posts.json blog/private/posts.enc.json < password.txt`. Keep `posts.json` (plain text) and the password **outside** this public repository. |
| `tools/encrypt-private-file.js`, `blog/private/files/` | Files that a private post offers for download (for example a slide deck). Each file is encrypted with its own random key, and that key is kept only inside the password-encrypted posts: `node tools/encrypt-private-file.js deck.pptx blog/private/files/file-YYYYMMDD-N.enc.json "Label" > entry.json`, then paste the printed entry into the post's `attachments` and re-encrypt the posts. To make visitors type a second password before downloading, add `--locked` and pipe that password in: `node tools/encrypt-private-file.js --locked deck.pptx blog/private/files/file-YYYYMMDD-N.enc.json "Label" < file-password.txt`. The entry then holds `"locked": true` and no key, so the page password alone cannot open the file. Use neutral file names (`file-YYYYMMDD-N`), because the repository is public. Private posts can also use `blocks` (headings, paragraphs, lists, tables, https links, `details` sections that open and close, and `image` pictures). |
| `tools/encrypt-private-images.js`, `tools/image-size.js` | Encrypts pictures for a private post, such as slide images, each with its own key: `node tools/encrypt-private-images.js blog/private/files/file-YYYYMMDD slide-01.jpg slide-02.jpg … > images.json`, then add `alt` text (required) and a `caption` to each printed block and re-encrypt the posts. The page decrypts each picture only when it comes near the screen. |
| `tools/qr_svg.py` | Makes the QR code image with only the Python standard library. To remake it: `python3 tools/qr_svg.py "https://amnuay.net" images/qr-amnuay-net.svg` |
| `assets/js/scroll-fade.js`, `assets/js/scroll-fade-page.js` | Scroll fade: each section is fully shown in the middle of the screen and fades as it moves away. Off for visitors who prefer reduced motion. The other files in `assets/js/` belong to the old template and are no longer used. |
| `assets/js/analytics.js`, `assets/js/analytics-page.js` | Counts section visits with Google Analytics, only after the visitor accepts. See [Visitor statistics](#visitor-statistics-google-analytics). |
| `images/` | Photos and pictures used on the page. |
| `00 Backup/` | Older versions of files. Each backup name ends with the date and time it was saved, as `YYYYMMDD.HHMM`. |
| `tests/` | Automatic checks in plain Python and Node.js, using only their standard libraries (no extra packages). |
| `.github/workflows/static.yml` | The GitHub Actions workflow that publishes the site. |
| `RELEASE_NOTES.md` | What changed in each release. |
| `README.txt` | The original notes from the "Prologue" template by HTML5 UP. |

## How the site is published

Every push to the `master` branch runs the workflow in `.github/workflows/static.yml`. It uploads the repository and deploys it to GitHub Pages. You can also start it by hand from the **Actions** tab ("workflow_dispatch").

## Working on the site

1. **Back up first.** Before changing a file, copy the old version into `00 Backup/` and add the date and time to its name, for example `README 20261215.1444.md`. Do not delete old versions.
2. **Preview locally.** Open `index.html` in a web browser, or run a small local web server from the repository folder:

   ```bash
   python3 -m http.server 8000
   # then open http://localhost:8000
   ```

3. **Run the tests.**

   ```bash
   python3 -m unittest discover -s tests
   node --test tests/*.test.js
   ```

4. **Changing home page text?** Text that shows in both languages has a `data-i18n="key"` (or `data-i18n-attr="attribute:key"`) in `index.html`. Change the English there and the Thai under the same key in `assets/js/i18n-th.js`. New text needs a new key in both places; the tests fail if a key has no Thai text. The page sets `lang="th"` when Thai is showing, and the blog section keeps `lang="en"`, so screen readers use the right voice ([W3C: declaring language in HTML](https://www.w3.org/International/questions/qa-html-language-declarations), [WCAG 3.1.2 Language of Parts](https://www.w3.org/WAI/WCAG21/Understanding/language-of-parts.html)).
5. **Check the page** against the [design checklist](#design-checklist-before-each-change) below.
6. **Open a pull request** to `master`. The site goes live after it is merged.

---

## Visitor statistics (Google Analytics)

The home page and the public blog posts can count visits with Google Analytics 4, measurement ID `G-2N59M8NH6V`.

- **Consent first.** The Google script is not loaded until the visitor selects "Accept". Google calls this basic consent mode: for a visitor who refuses, "no data is transferred to Google at all" ([Google: consent mode overview](https://developers.google.com/tag-platform/security/concepts/consent-mode)). The "Cookie choices" button in the footer changes the choice later.
- **What is counted.** Each home page section has a `data-track="name"`. When it stays in view for one second, the page sends one `section_view` event with `section_name`, once per page load. A new section needs its own `data-track` name.
- **What our scripts never send.** Names, email addresses and contact form text. Advertising features are switched off.
- **Private notes.** `blog/private.html` does not load these scripts. Keep it that way.
- **Live addresses only.** Visits count only on the addresses in `LIVE_HOSTS` (`assets/js/analytics.js`). Previews and local copies show the message but send nothing.
- **Seeing the sections in reports.** In Google Analytics, create an event-scoped custom dimension for the event parameter `section_name` ([Google: create event-scoped custom dimensions](https://support.google.com/analytics/answer/14239696?hl=en)).
- **No Google Tag Manager.** The site loads the Google tag directly. Adding a Tag Manager container that also sends to this ID could count visits twice.

---

## Website design notes

These notes explain the ideas this site follows. Each point links to the original source, so you can read more.

### Responsive Web Design (RWD)

**What it is.** Mozilla Developer Network (MDN) defines it as "a web design approach to make web pages render well on all screen sizes and resolutions while ensuring good usability" ([MDN: Responsive web design](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/CSS_layout/Responsive_Design)).

**Main techniques** (from the same MDN page):

- **Viewport meta tag** so phones show the page at their real width: `<meta name="viewport" content="width=device-width, initial-scale=1" />` ([MDN: viewport meta tag](https://developer.mozilla.org/en-US/docs/Web/HTML/Viewport_meta_tag)).
- **Media queries and breakpoints** that change the layout at certain screen widths. Start with the small screen layout first ("mobile first"), then add rules for wider screens ([MDN: Media query fundamentals](https://developer.mozilla.org/en-US/docs/learn/css/css_layout/media_queries)).
- **Flexible layouts** with Flexbox and CSS Grid instead of fixed pixel widths.
- **Flexible images**: `max-width: 100%`, plus `srcset` and `sizes` so small screens download smaller pictures.
- **Relative units** such as `rem` and `%` for text and spacing.

**On this site.** `assets/css/site.css` uses CSS Grid and Flexbox with breakpoints at 900 and 640 pixels. On phones the cards, the work experience, education and volunteering timelines and the career path stack into one column.

**Done.** The viewport tag no longer has `user-scalable=no`, which MDN warns "prevents people experiencing low vision conditions from being able to read and understand page content" ([MDN: viewport meta tag](https://developer.mozilla.org/en-US/docs/Web/HTML/Viewport_meta_tag)). Visitors can zoom.

### HTML5 and meaningful structure

**What it is.** HTML5 is now kept as the "HTML Living Standard" by the Web Hypertext Application Technology Working Group (WHATWG) ([HTML Standard](https://html.spec.whatwg.org/)). It gives elements that describe what each part of a page *means*, not only how it looks.

**Key elements** ([HTML Standard: Sections](https://html.spec.whatwg.org/dev/sections.html)):

| Element | Use it for |
| --- | --- |
| `<header>` | The top of the page or of a section (name, logo). |
| `<nav>` | A group of main navigation links, such as the side menu. |
| `<main>` | The main content of the page (one per page). |
| `<section>` | A themed part of the page, such as Portfolio or Contact. |
| `<article>` | Content that stands on its own, such as one blog post. |
| `<footer>` | The end of a page or section (copyright, contact links). |
| `<h1>` to `<h6>` | Headings in order, without skipping levels. |

**Why it matters.** Screen readers, search engines and browser "reader" modes all use these elements to understand the page ([MDN: HTML, a good basis for accessibility](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/HTML)).

**Done on this site:**

- The page language is set on the root element: `<html lang="en">` ([MDN: `lang` attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/lang)).
- The main content is wrapped in `<main>`, and each blog post uses `<article>`.
- Every page has a short `<meta name="description">` so search results show a good summary ([MDN: `<meta name>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name)).

### Usability

**What it is.** How easy and pleasant the site is to use. A well-known guide is Jakob Nielsen's 10 usability heuristics (rules of thumb) from the Nielsen Norman Group (NN/g) ([NN/g: 10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)):

1. Visibility of System Status
2. Match Between the System and the Real World
3. User Control and Freedom
4. Consistency and Standards
5. Error Prevention
6. Recognition Rather than Recall
7. Flexibility and Efficiency of Use
8. Aesthetic and Minimalist Design
9. Help Users Recognize, Diagnose, and Recover from Errors
10. Help and Documentation

**What this means for a personal site:**

- The top menu stays visible on larger screens, so visitors always know where they can go (heuristic 1).
- Menu names are plain words: Portfolio, Experience, Education, Volunteering, Blog, About, Contact (heuristic 2).
- Every page part uses the same fonts, colors and button styles (heuristic 4).
- Show only what helps the visitor; remove leftover demo text and placeholder links such as `href="#"` (heuristic 8).
- Make contact easy to find from every screen size.

### Accessibility

**What it is.** Making the site usable for everyone, including people with low vision, blindness, hearing loss or limited movement. The main standard is the Web Content Accessibility Guidelines (WCAG) 2.2 from the World Wide Web Consortium (W3C). Level AA is the usual target.

**Key rules to follow:**

- **Color contrast:** normal text needs a contrast ratio of at least 4.5:1, and large text at least 3:1 (WCAG 1.4.3, Level AA) ([W3C: Understanding Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)).
- **Resize text:** text must work when zoomed to 200 percent "without loss of content or functionality" (WCAG 1.4.4, Level AA) ([W3C: Understanding Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)).
- **Text for images:** every informative picture needs a short `alt` description. Purely decorative pictures should keep an empty `alt=""` ([MDN: `<img>` element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/img)).
- **Keyboard use:** every link and button must work with the Tab and Enter keys, and show a visible focus outline.
- **Language:** set `lang` on `<html>` so screen readers use the right voice.

**On this site.** The profile photo has a short description, icons are marked as decorative, and the colours were checked against the 4.5:1 contrast rule (the tests check this too). Text uses only regular (400), medium (500) and semibold (600) weights so it stays easy to read.

### Speed and performance

**What it is.** A fast site keeps visitors. Google's Core Web Vitals measure three things, with these "good" targets ([web.dev: Web Vitals](https://web.dev/articles/vitals)):

| Measure | What it checks | Good target |
| --- | --- | --- |
| Largest Contentful Paint (LCP) | How fast the main content appears | 2.5 seconds or less |
| Interaction to Next Paint (INP) | How fast the page reacts to a click or tap | 200 milliseconds or less |
| Cumulative Layout Shift (CLS) | How much the page jumps while loading | 0.1 or less |

**Simple ways to stay fast:**

- Compress images and set `width` and `height` on them so the page does not jump.
- Add `loading="lazy"` to images lower down the page ([MDN: `<img>` element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/img)).
- Keep scripts small; load only what the page uses.

---

## Design checklist before each change

Use this list before opening a pull request:

- [ ] Old file copied to `00 Backup/` with a `YYYYMMDD.HHMM` time stamp.
- [ ] Page looks right on a phone (about 375 pixels wide), a tablet and a desktop screen.
- [ ] Page can be zoomed to 200 percent and nothing is cut off.
- [ ] Headings go in order and the main HTML5 elements are used.
- [ ] Every meaningful image has a useful `alt` text.
- [ ] Text has enough color contrast (4.5:1 for normal text).
- [ ] All links work; no placeholder `href="#"` links remain.
- [ ] Everything can be reached and used with the keyboard only.
- [ ] Tests pass: `python3 -m unittest discover -s tests` and `node --test tests/*.test.js`.

---

## Credits and licenses

- **Design:** custom design in `assets/css/site.css` (2026). The earlier "Prologue" template by [HTML5 UP](https://html5up.net) is still in the repository under the Creative Commons Attribution 3.0 license (see `LICENSE.txt` and `README.txt`), but the pages no longer use it.
- **Icons:** social icons from [Font Awesome Free](https://fontawesome.com/license/free) 6.5.0 (Creative Commons Attribution 4.0), copied into the page as inline SVG (Scalable Vector Graphics).
- **Scripts:** the pages use only the site's own scripts, plus the Google Analytics script for visitors who accept it. jQuery, Scrollex and Responsive Tools from the old template are still in `assets/js/` but not loaded.
- **Repository license:** GNU General Public License version 3 (see `LICENSE`).

Thanks for visiting. Enjoy!
