# Release Notes

## Version 1.8.0 (2026-12-22)

### Summary
Google Analytics can now show which sections visitors read, after they agree.

### Changes
- **Consent message** (English and Thai) with equal "Refuse" and "Accept" buttons. Nothing is loaded from Google before "Accept". "Cookie choices" in the footer changes the choice; refusing later also deletes the Google Analytics cookies.
- **Section visits**: one `section_view` event for each home page section that stays in view for one second. Public blog posts count page views. The private notes page is not tracked.
- **Tests**: the counting rules, the consent message on every public page, and that the private notes page has no tracking.

## Version 1.7.2 (2026-12-18)

### Changes
- **Certificate icon on the same line**: the icon showed below the year on phones still using the old stylesheet, where every `svg` is a block. The icon now has its own inline style and CSS rule, so it stays beside the year.
- **Fresh stylesheet**: the home page and blog pages now load `site.css?v=20261218`, so browsers fetch the new copy instead of an old cached one. Change the `v=` value whenever `site.css` changes.

## Version 1.7.1 (2026-12-18)

### Changes
- **Certificate links**: removed the "(verify, opens in a new tab)" text, which showed on the live site (the browser kept an older copy of the stylesheet that did not hide it). Only the small icon is shown now. Screen readers still hear "opens in a new tab" from the icon's own label, in English and Thai.

## Version 1.7.0 (2026-12-18)

### Summary
Certificates with a working online check now link to it, marked by a small "opens elsewhere" icon.

### Changes
- **Verification links** (open in a new tab): LOMA ACS, ALMI and FLMI Level I (verify.loma.org), AWS Certified Solutions Architect – Associate and Cisco CCIE (Credly), Automation Anywhere Solution Architect (v11), Columbia+ AI Cybersecurity and Governance, and Anthropic Claude 101 (Skilljar). Each link has hidden text for screen readers, in English and Thai.
- **New certificates**: Columbia+ AI Cybersecurity and Governance (2026) and Anthropic Claude 101 (2026) under Freelance Consultant; UiPath RPA Developer Advanced (2019) under NRI. The old "Automation Anywhere 2018" entry is replaced by its updated certificate, Automation Anywhere Solution Architect (v11) (2019), as the owner confirmed.
- **AWS Solutions Architect year**: 2022 changed to 2023, the issue date shown on Credly (6 January 2023).
- Certificates without a working public link (ITIL Foundation, UiPath) stay as plain text.
- **Tests**: checks for every link, its new-tab and screen-reader text, and the new certificate count (21).

## Version 1.6.5 (2026-12-17)

### Changes
- **About**: the first paragraph now says the career was almost entirely with multinational companies, mentions end-to-end technology delivery, and that Amnuay is a registered accountant who fully understands business regulations in Thailand (English and Thai). Small spacing fixes in the Thai text around "กว่า 25 ปี".

## Version 1.6.4 (2026-12-17)

### Changes
- **Years of experience**: now "25+ years" in headings and short labels, and "more than 25 years" in sentences and the search description, in English and Thai ("กว่า 25 ปี").

## Version 1.6.3 (2026-12-17)

### Changes
- **Education intro**: no longer says "all from universities in Bangkok, Thailand". It now mentions degrees from universities in Thailand, international certifications and sit-in study at a leading university in the United States (English and Thai).

## Version 1.6.2 (2026-12-17)

### Changes
- **Education**: the Electrical Engineering entry has four more tags: Microwave, Radio Frequency Management, Mobile Networking and High-Speed Backbone Connection, with Thai text for each.

## Version 1.6.1 (2026-12-17)

### Summary
The dotted career path line now reads newest first.

### Changes
- **Career path**: starts with "Organization leader" (the highlighted "now" dot) and ends with "Technical engineer", left to right on wide screens and top to bottom on phones. Same order as the Work Experience timeline. The list uses `<ol reversed>` so screen readers count down too.
- **Tests**: new check for the order.

## Version 1.6.0 (2026-12-17)

### Summary
New newest role in Work Experience: Freelance Consultant, May 2026 to now.

### Changes
- **Work Experience**: new first entry "Freelance Consultant" (Independent), May 2026 to Present. Summary covers accounting and tax planning for SMEs (small and medium-sized enterprises), governance consulting for financial services, and AI harness research and implementation. Tags: Freelance, Accounting for SMEs, Tax planning, Financial service governance, AI Harness, Agentic Development Framework, ITMX CFR, SEC DA Governance.
- **Thai version**: Thai text for the new entry's dates, summary and company line. Title and tags stay English, like the other roles.
- **Tests**: role count is now 12, and a new test checks the freelance entry and its tags.

## Version 1.5.0 (2026-12-17)

### Summary
The home page now has a Thai (ไทย) version. English loads first; an EN / ไทย switch sits at the top right. The blog is marked English only.

### Changes
- **Language switch**: two buttons, EN and ไทย, at the top right of the header (under the menu on phones). The page always opens in English. A visitor who picks Thai keeps Thai while they move around the site in the same browser tab (for example, opening a blog post and coming back). Closing the tab forgets the choice. The switch needs JavaScript, so it is hidden when JavaScript is off and the page simply stays in English.
- **Thai text**: the menu, intro, career path, Portfolio, Work Experience summaries and dates, Education (degrees, universities, summaries, tags), About, Contact (labels, button, error and status messages), photo and QR code dialogs, footer, page title and search description. Image descriptions and screen reader labels are translated too. Company names, job titles, skill tags and certifications stay in English because they are proper names or industry terms.
- **Blog**: stays English. The blog section on the home page shows an "EN" badge with "The blog is in English only." (in Thai when Thai is showing), and each blog page shows "English only" with a Thai line.
- **Thai fonts**: when Thai is showing, the page uses fonts that have Thai letters (Noto Sans Thai, Leelawadee UI, Sukhumvit Set, Thonburi) and a taller line height for headings so Thai vowel and tone marks are not cut.
- **Contact form**: `contact.js` now also returns short error codes (`empty`, `too-long`, `invalid`) so `site.js` can show each message in the visitor's language. Messages on screen change language when the visitor switches.
- **Tests**: new `tests/i18n.test.js` (language logic edge cases, every page key has Thai text, every Thai text is used and contains Thai letters, blog keeps English). `tests/test_site_pages.py` has a new `TestLanguageSwitch` class. `tests/contact.test.js` checks the new error codes.

## Version 1.4.0 (2026-12-17)

### Summary
New Education section, in the same timeline style as Work Experience.

### Changes
- **Education section**: three degrees from the June 2026 CV (curriculum vitae), newest first: Bachelor of Accounting (University of the Thai Chamber of Commerce, 2019 to 2021), MBA (Master of Business Administration, Rangsit University, 2008 to 2010) and Electrical Engineering (Thammasat University, 1996 to 2000). Same layout as Work Experience: dates on the left, degree, university, a 2 to 3 sentence summary and pill tags on the right, stacked on mobile, with the same hover tint. It reuses the existing timeline styles, so no CSS (Cascading Style Sheets) change was needed.
- **Electrical Engineering tags** (owner request): Microwave, Radio Frequency Management, Mobile Networking, High-Speed Backbone Connection.
- **Menu**: new "Education" link after "Experience".
- **Tests**: `tests/test_site_pages.py` has a new `TestEducation` class (section and menu link, position, degree, university, dates, GPA, summary length, tags). The Work Experience order test now looks only inside its own section.

## Version 1.3.1 (2026-12-16)

### Summary
The contact form has a Subject field.

### Changes
- **Contact form**: new required Subject field (up to 150 characters). The email opens in the visitor's mail app with the subject "[Website] <their subject>". Line breaks in a subject become single spaces, because a mail subject is one line.
- **Tests**: `tests/contact.test.js` covers the new field (empty, too long, wrong type, special characters, line breaks).

## Version 1.3.0 (2026-12-16)

### Summary
New profile photo, a lighter and easier-to-read colour scheme, and a Work Experience timeline built from the June 2026 CV (curriculum vitae).

### Changes
- **Profile photo**: `images/profile.jpg` (640 x 800, cropped from the new photo). The link preview image `images/og-card.jpg` uses it too.
- **Colours**: page `#F8FAFC`, cards `#FFFFFF`, borders `#E2E8F0`, headings `#0F172A`, body text `#334155`, dates and metadata `#475569`.
- **Font weights**: 400 for body text, 500 for labels and dates, 600 for headings and job titles. No thin or extra-bold weights.
- **Work Experience section**: 11 roles from 2000 to 2026, newest first. Dates on the left (about 25%), title, company, a 2 to 3 sentence summary and pill tags on the right (about 75%). Stacks on mobile. Hover gives a light tint and border without fading other entries. Phone number and personal email from the CV are not shown.
- **About**: updated to 25 years of experience, as stated in the CV.
- **Certifications**: 18 certifications from the CV, each shown under the role held when it was earned, with its year. Training courses without a certification are not listed.
- **Tags and summaries**: refined from the owner's review comments on the preview.
- **Scroll fade**: as you scroll, each block of content (a heading area, a card, a job, a blog post) is fully shown when it reaches the middle of the screen and fades towards transparent as it moves away. Tall sections such as Portfolio and Work Experience fade piece by piece, so they fade too. Section backgrounds stay solid. It is turned off for visitors who ask their device for reduced motion, a section with keyboard focus is always fully shown, and printing shows everything. Logic in `assets/js/scroll-fade.js` (pure functions, unit tested), page wiring in `assets/js/scroll-fade-page.js`.
- **Photo zoom**: selecting the profile photo opens the full, uncropped photo (`images/profile-full.jpg`, 1200 x 1600, camera data removed) over the page. Close it with the X button, the Escape key, or a click anywhere. The full photo downloads in the background once the page has loaded (or as soon as the pointer or keyboard reaches the portrait), so it shows at once; skipped when the browser's data saver is on. Without JavaScript the photo is a plain link to the full picture. Logic in `assets/js/zoom-dialog.js`.
- **Website link and QR code**: under the photo, a link to amnuay.net and a small QR code that opens a big, scannable QR code in the same kind of dialog. The QR code (`images/qr-amnuay-net.svg`) is made by `tools/qr_svg.py`, a QR code maker that uses only the Python standard library (byte mode, error correction level M, versions 1 to 10). It was checked with the independent ZXing scanner for versions 1 to 10, and `tests/test_qr_svg.py` checks it against known values from the QR code standard.
- **Private notes**: a password-protected area in the Blog section (`blog/private.html`). The posts are stored only in encrypted form (`blog/private/posts.enc.json`, AES-GCM with a key made from the password by PBKDF2-SHA-256 at 600,000 iterations, the OWASP recommendation). The visitor's browser decrypts them, so the password is never sent over the network and is not stored anywhere in the site or repository. The page is hidden from search engines. Logic in `assets/js/private-vault.js`, page wiring in `assets/js/private-blog-page.js`, encryption tool `tools/encrypt-private-blog.js` (Node.js built-ins only), tests in `tests/private-vault.test.js`.
- **Tests**: added checks for the timeline, the colour tokens, font weights, WCAG (Web Content Accessibility Guidelines) AA contrast, and the scroll fade (`tests/scroll-fade.test.js`).

## Version 1.2.0 (2026-12-15)

### Summary
A full redesign of the website, plus fixes for the issues found in the review.

### Changes
- **New design** (`assets/css/site.css`): top navigation bar instead of the sidebar (which covered the page content), a cool mist and jade colour palette that meets WCAG (Web Content Accessibility Guidelines) AA contrast, and a "My path so far" career line as the signature element. No web fonts, jQuery or icon CDN (content delivery network) are needed any more.
- **Contact form** opens the visitor's mail app with the name, email and message filled in (`assets/js/contact.js` for the logic, `assets/js/site.js` for the page). Clear messages appear next to fields that need fixing.
- **Blog**: wrote both posts (`blog/post-1.html`, `blog/post-2.html`) with linked sources, and fixed the links (they started with `/`, which breaks on GitHub Pages project sites).
- **Portfolio**: replaced the template stock photos with icon cards and a one-line description for each area.
- **Text fixes**: "most of of", "Parttime", placeholder Latin text, clearer page title.
- **Accessibility**: zoom allowed again, every image has a description, page language declared, form labels, skip link, visible keyboard focus, reduced motion respected.
- **Search and link previews**: meta description and Open Graph tags on every page, and a new 57 KB preview image (`images/og-card.jpg`) instead of the 1.7 MB `og.png`.
- **Photo**: `images/portrait.jpg` is `MyPic.png` cropped to remove its built-in shadow. The original is unchanged.
- **Backups**: previous versions are in `00 Backup/` with a YYYYMMDD.HHMM suffix.
- **Tests**: `tests/contact.test.js` (Node.js built-in test runner) and `tests/test_site_pages.py` (Python standard library). Run `node --test tests/*.test.js` and `python3 -m unittest discover -s tests`.

## Version 1.1.1 (2026-12-15)

### Summary
Removed the X (formerly Twitter) link from the social media list in the sidebar.

### Changes
- **index.html**: Removed the X link. LinkedIn, GitHub, Facebook and Email stay.
- **Backup**: The previous page is kept as `00 Backup/index 20261215.1429.html`.
- **Tests**: Added `tests/test_social_links.py` (Python standard library only). It reads the real page and checks that no X / Twitter link is left and that the other four links are still there, plus edge cases and error handling.

## Version 1.1.0 (2026-11-04)

### Summary
This release implements repository security protection by establishing a comprehensive Git Ignore rule set to prevent unintentional leakage of sensitive credentials, private keys, environment files, and system clutter. It also adds a rigorous, zero-dependency unit test suite to continuously verify security exclusion rules.

### Features Added
- **Security Git Ignore Configuration**: Added a comprehensive `.gitignore` ([`.gitignore`](file:///D:/GitHub/hello-world/.gitignore)) covering:
  - Environment and secret configuration files (`.env`, `.env.*`, `secrets*`, `credentials*`)
  - Cryptographic private keys and certificates (`*.key`, `*.pem`, `*.pfx`, `id_rsa*`, `id_ed25519*`)
  - Authentication tokens and cloud credential directories (`*.token`, `*.jwt`, `.aws/`, `.gcloud/`, `.azure/`)
  - Operating system clutter (Microsoft Windows `Thumbs.db`, `desktop.ini`, Apple macOS `.DS_Store`)
  - Integrated Development Environment (IDE) files (`.vscode/`, `.idea/`, swap files)
  - Diagnostic logs, process crash dumps, and temporary backup files (`*.log`, `*.dmp`, `*.bak`, `*.tmp`)
  - Dependency caches and build directories (`node_modules/`, `dist/`, `build/`, `.sass-cache/`)
  - Database stores and dump exports (`*.sqlite`, `*.db`, `*.sql`)
- **Automated Security Unit Tests**: Implemented an automated test suite in pure Python 3 standard library ([`tests/test_gitignore_security.py`](file:///D:/GitHub/hello-world/tests/test_gitignore_security.py)) with zero external dependencies, validating real Git ignore logic across insecure patterns, edge cases, negative tests for public assets, and error handling.
- **Repository Document Review**: Completed a thorough security audit of all repository documents, including [`README.md`](file:///D:/GitHub/hello-world/README.md), [`README.txt`](file:///D:/GitHub/hello-world/README.txt), [`LICENSE`](file:///D:/GitHub/hello-world/LICENSE), [`LICENSE.txt`](file:///D:/GitHub/hello-world/LICENSE.txt), [`00 Backup/`](file:///D:/GitHub/hello-world/00%20Backup), and GitHub workflow definitions.
