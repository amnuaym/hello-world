"""
Quality checks for the website pages (index.html and blog/*.html).

Uses only the Python standard library. Each test reads the real files on disk
and checks accessibility basics, search/preview tags, working local links,
and that template placeholder text is gone.

Run: python3 -m unittest discover -s tests
"""

from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from typing import Dict, Final, List, Optional, Tuple
from urllib.parse import urlsplit, unquote
import re
import unittest


REPO_ROOT: Final[Path] = Path(__file__).resolve().parent.parent
SITE_URL: Final[str] = "https://amnuaym.github.io/hello-world/"
PAGES: Final[Tuple[Path, ...]] = (
    REPO_ROOT / "index.html",
    REPO_ROOT / "blog" / "post-1.html",
    REPO_ROOT / "blog" / "post-2.html",
)
PLACEHOLDER_WORDS: Final[Tuple[str, ...]] = ("elementum", "lorem ipsum", "parturient", "html5 up")
KNOWN_TYPOS: Final[Tuple[str, ...]] = ("most of of", "parttime")


@dataclass(frozen=True)
class Tag:
    """One start tag with its attributes (immutable)."""

    name: str
    attrs: Tuple[Tuple[str, str], ...]

    def get(self, key: str) -> Optional[str]:
        for name, value in self.attrs:
            if name == key:
                return value
        return None


class _Collector(HTMLParser):
    """Collect every start tag and all visible text of a page."""

    def __init__(self) -> None:
        super().__init__()
        self.tags: List[Tag] = []
        self.text: List[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        self.tags.append(Tag(tag, tuple((k, v or "") for k, v in attrs)))
        if tag in ("script", "style"):
            self._skip_depth += 1

    def handle_startendtag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        self.tags.append(Tag(tag, tuple((k, v or "") for k, v in attrs)))

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style") and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self.text.append(data)


@dataclass(frozen=True)
class ParsedPage:
    path: Path
    tags: Tuple[Tag, ...]
    text: str

    def find(self, name: str) -> Tuple[Tag, ...]:
        return tuple(t for t in self.tags if t.name == name)

    def meta(self, key: str) -> Optional[str]:
        for tag in self.find("meta"):
            if tag.get("name") == key or tag.get("property") == key:
                return tag.get("content")
        return None

    def ids(self) -> Tuple[str, ...]:
        return tuple(t.get("id") for t in self.tags if t.get("id"))


def parse_page(path: Path) -> ParsedPage:
    """
    Parse an HTML file into tags and visible text.

    Raises:
        TypeError: if path is not a Path.
        FileNotFoundError: if the file does not exist.
        ValueError: if the file is empty.
    """
    if not isinstance(path, Path):
        raise TypeError(f"Expected Path, got {type(path).__name__}")
    if not path.is_file():
        raise FileNotFoundError(f"Page not found: {path}")
    source = path.read_text(encoding="utf-8")
    if not source.strip():
        raise ValueError(f"Page is empty: {path}")
    collector = _Collector()
    collector.feed(source)
    collector.close()
    return ParsedPage(path, tuple(collector.tags), " ".join(collector.text))


def resolve_local_target(page: Path, reference: str) -> Optional[Tuple[Path, str]]:
    """
    Turn a link on a page into (file on disk, #fragment), or None for external links.

    "https://amnuaym.github.io/hello-world/x" is treated as the local file "x".

    Raises:
        TypeError: if arguments have the wrong type.
        ValueError: if reference is empty.
    """
    if not isinstance(page, Path) or not isinstance(reference, str):
        raise TypeError("page must be a Path and reference a str")
    if not reference.strip():
        raise ValueError("reference is empty")
    if reference.startswith(SITE_URL):
        return (REPO_ROOT / unquote(reference[len(SITE_URL):] or "index.html"), "")
    parts = urlsplit(reference)
    if parts.scheme or parts.netloc:
        return None  # External site, mailto:, etc.
    if parts.path.startswith("/"):
        # Root links break on GitHub Pages project sites (they skip /hello-world/).
        return (REPO_ROOT / "__root_relative_link_not_allowed__" / parts.path.lstrip("/"), parts.fragment)
    target = (page.parent / unquote(parts.path)).resolve() if parts.path else page
    return (target, parts.fragment)


I18N_ATTRIBUTE: Final["re.Pattern[str]"] = re.compile(r'\sdata-i18n(?:-attr)?="[^"]*"')


def without_i18n_keys(source: str) -> str:
    """
    Remove the language-switch attributes (data-i18n and data-i18n-attr) from HTML,
    so markup checks written for the English page still read the same.

    Raises:
        TypeError: if source is not a str.
    """
    if not isinstance(source, str):
        raise TypeError(f"Expected str, got {type(source).__name__}")
    return I18N_ATTRIBUTE.sub("", source)


class TestEveryPage(unittest.TestCase):
    """Checks that apply to the home page and every blog post."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.pages = tuple(parse_page(p) for p in PAGES)

    def test_language_is_declared(self) -> None:
        for page in self.pages:
            with self.subTest(page=page.path.name):
                self.assertEqual(page.find("html")[0].get("lang"), "en")

    def test_zoom_is_allowed(self) -> None:
        for page in self.pages:
            with self.subTest(page=page.path.name):
                viewport = page.meta("viewport") or ""
                self.assertNotIn("user-scalable=no", viewport.replace(" ", ""))
                self.assertNotIn("maximum-scale=1", viewport.replace(" ", ""))

    def test_every_image_has_a_description(self) -> None:
        for page in self.pages:
            for img in page.find("img"):
                with self.subTest(page=page.path.name, src=img.get("src")):
                    self.assertTrue((img.get("alt") or "").strip(), "img needs a non-empty alt text")

    def test_search_and_preview_tags(self) -> None:
        for page in self.pages:
            with self.subTest(page=page.path.name):
                description = page.meta("description") or ""
                self.assertGreaterEqual(len(description), 50)
                self.assertLessEqual(len(description), 200)
                for key in ("og:title", "og:description", "og:url", "og:image"):
                    self.assertTrue(page.meta(key), f"missing {key}")
                self.assertTrue(page.find("title"))

    def test_preview_image_exists_and_is_small(self) -> None:
        for page in self.pages:
            with self.subTest(page=page.path.name):
                target = resolve_local_target(page.path, page.meta("og:image") or "x")
                self.assertIsNotNone(target)
                image_file = target[0]
                self.assertTrue(image_file.is_file(), f"{image_file} missing")
                self.assertLess(image_file.stat().st_size, 300_000, "preview image should be under 300 KB")

    def test_local_links_and_files_exist(self) -> None:
        for page in self.pages:
            for tag in page.tags:
                for attr in ("href", "src"):
                    value = tag.get(attr)
                    if not value or tag.name == "meta":
                        continue
                    target = resolve_local_target(page.path, value)
                    if target is None:
                        continue
                    file_path, fragment = target
                    with self.subTest(page=page.path.name, link=value):
                        self.assertTrue(file_path.is_file(), f"{value} points to a missing file")
                        if fragment:
                            self.assertIn(fragment, parse_page(file_path).ids(), f"#{fragment} not found")

    def test_no_placeholder_text_or_known_typos(self) -> None:
        for page in self.pages:
            lowered = page.text.lower()
            for word in PLACEHOLDER_WORDS + KNOWN_TYPOS:
                with self.subTest(page=page.path.name, word=word):
                    self.assertNotIn(word, lowered)

    def test_new_tab_links_are_safe(self) -> None:
        for page in self.pages:
            for link in page.find("a"):
                if link.get("target") == "_blank":
                    with self.subTest(page=page.path.name, href=link.get("href")):
                        self.assertIn("noopener", link.get("rel") or "")

    def test_no_dead_hash_links(self) -> None:
        for page in self.pages:
            for link in page.find("a"):
                with self.subTest(page=page.path.name):
                    self.assertNotEqual(link.get("href"), "#")


class TestHomePage(unittest.TestCase):

    @classmethod
    def setUpClass(cls) -> None:
        cls.page = parse_page(REPO_ROOT / "index.html")

    def test_title_is_descriptive(self) -> None:
        source = without_i18n_keys((REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertIn("<title>Amnuay Mekchompu | Technology and Transformation Leader</title>", source)

    def test_contact_form_is_wired_to_mail_app(self) -> None:
        forms = [f for f in self.page.find("form") if f.get("id") == "contact-form"]
        self.assertEqual(len(forms), 1)
        self.assertRegex(forms[0].get("data-recipient") or "", r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
        scripts = [s.get("src") for s in self.page.find("script")]
        self.assertEqual(scripts, [
            "assets/js/i18n.js", "assets/js/i18n-th.js?v=20261222.2", "assets/js/i18n-page.js",
            "assets/js/contact.js", "assets/js/site.js",
            "assets/js/scroll-fade.js", "assets/js/scroll-fade-page.js",
            "assets/js/zoom-dialog.js",
            "assets/js/analytics.js", "assets/js/analytics-page.js",
        ])

    def test_portrait_opens_the_full_photo(self) -> None:
        """The portrait links to the full photo (works without JavaScript) and a dialog shows it."""
        links = [a for a in self.page.find("a") if "portrait-link" in (a.get("class") or "").split()]
        self.assertEqual(len(links), 1)
        full_photo = links[0].get("href") or ""
        self.assertEqual(full_photo, "images/profile-full.jpg")
        target = REPO_ROOT / full_photo
        self.assertTrue(target.is_file(), f"{full_photo} is missing")
        self.assertLess(target.stat().st_size, 400_000, "keep the full photo small enough to load quickly")
        self.assertEqual(target.read_bytes()[:3], b"\xff\xd8\xff", "full photo must be a JPEG")

        dialogs = [d for d in self.page.find("dialog") if d.get("id") == "photo-dialog"]
        self.assertEqual(len(dialogs), 1)
        self.assertTrue((dialogs[0].get("aria-label") or "").strip(), "dialog needs a name")
        self.assertIn(f'src="{full_photo}"', self.source_between('id="photo-dialog"', "</dialog>"))
        self.assertIn('aria-label="Close the photo"', self.source_between('id="photo-dialog"', "</dialog>"))

    def test_website_link_and_qr_code_sit_under_the_photo(self) -> None:
        """A link to amnuay.net and a small QR code that opens a big one, both inside the portrait block."""
        block = self.source_between('class="portrait-block"', 'class="site-card"')
        self.assertIn('class="portrait-link"', block, "the photo comes first in the block")
        card = self.source_between('class="site-card"', "</div>")
        self.assertIn('href="https://amnuay.net"', card)
        self.assertIn('data-zoom-dialog="qr-dialog"', card)
        self.assertIn('src="images/qr-amnuay-net.svg"', card)
        dialog = self.source_between('id="qr-dialog"', "</dialog>")
        self.assertIn('src="images/qr-amnuay-net.svg"', dialog)
        self.assertIn('aria-label="Close the QR code"', dialog)
        self.assertIn('aria-label="QR code for amnuay.net"', self.source_between('<dialog id="qr-dialog"', ">"))

    def test_every_zoom_link_names_a_dialog_that_exists(self) -> None:
        dialog_ids = {d.get("id") for d in self.page.find("dialog")}
        zoom_links = [a for a in self.page.find("a") if a.get("data-zoom-dialog")]
        self.assertEqual(len(zoom_links), 2)
        for link in zoom_links:
            with self.subTest(link=link.get("href")):
                self.assertIn(link.get("data-zoom-dialog"), dialog_ids)
                self.assertTrue((REPO_ROOT / (link.get("href") or "")).is_file())

    def test_full_photo_has_no_hidden_metadata(self) -> None:
        """EXIF (camera and location data) is removed before publishing a photo."""
        data = (REPO_ROOT / "images" / "profile-full.jpg").read_bytes()
        self.assertNotIn(b"Exif\x00\x00", data)

    @staticmethod
    def source_between(start: str, end: str) -> str:
        """Return the raw index.html text from start up to the first end after it."""
        source = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        begin = source.index(start)
        return source[begin:source.index(end, begin)]

    def test_form_fields_have_labels(self) -> None:
        label_targets = {t.get("for") for t in self.page.find("label")}
        for field in self.page.find("input") + self.page.find("textarea"):
            with self.subTest(field=field.get("name")):
                self.assertIn(field.get("id"), label_targets)

    def test_blog_cards_link_to_real_posts(self) -> None:
        hrefs = {a.get("href") for a in self.page.find("a")}
        self.assertIn("blog/post-1.html", hrefs)
        self.assertIn("blog/post-2.html", hrefs)


class TestBlogPosts(unittest.TestCase):

    def test_posts_list_their_sources_with_https_links(self) -> None:
        for path in PAGES[1:]:
            page = parse_page(path)
            with self.subTest(page=path.name):
                self.assertIn("Sources", page.text)
                external = [a.get("href") for a in page.find("a") if (a.get("href") or "").startswith("https://")]
                self.assertGreaterEqual(len(external), 2)


class TestPrivateBlogPage(unittest.TestCase):
    """The private notes page: encrypted content, labelled password field, hidden from search."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.path = REPO_ROOT / "blog" / "private.html"
        cls.page = parse_page(cls.path)
        cls.source = cls.path.read_text(encoding="utf-8")

    def test_home_page_links_to_the_private_notes(self) -> None:
        hrefs = {a.get("href") for a in parse_page(REPO_ROOT / "index.html").find("a")}
        self.assertIn("blog/private.html", hrefs)

    def test_page_is_kept_out_of_search_engines(self) -> None:
        self.assertEqual(self.page.meta("robots"), "noindex, nofollow")

    def test_password_field_is_labelled_and_masked(self) -> None:
        fields = [i for i in self.page.find("input") if i.get("id") == "private-password"]
        self.assertEqual(len(fields), 1)
        self.assertEqual(fields[0].get("type"), "password")
        self.assertIn("private-password", {label.get("for") for label in self.page.find("label")})

    def test_page_holds_no_post_text_and_loads_the_scripts_in_order(self) -> None:
        self.assertNotIn("Welcome to my private notes", self.source)
        scripts = [s.get("src") for s in self.page.find("script")]
        self.assertEqual(scripts, ["../assets/js/private-vault.js?v=20261222.1", "../assets/js/private-blog-page.js?v=20261222.1"])

    def test_encrypted_file_exists_and_plain_text_is_not_in_the_repository(self) -> None:
        self.assertTrue((REPO_ROOT / "blog" / "private" / "posts.enc.json").is_file())
        plain_text_copies = [p for p in REPO_ROOT.rglob("posts.json") if ".git" not in p.parts]
        self.assertEqual(plain_text_copies, [], "plain-text private posts must stay out of the public repository")


class TestAnalyticsConsent(unittest.TestCase):
    """The consent message for Google Analytics, and the page that must never have it."""

    @staticmethod
    def consent_block(path: Path) -> str:
        """Return the consent message's HTML without the language-switch attributes."""
        source = without_i18n_keys(path.read_text(encoding="utf-8"))
        begin = source.index('<section id="consent"')
        return source[begin:source.index("</section>", begin)]

    def test_every_public_page_asks_with_the_same_words(self) -> None:
        blocks = {self.consent_block(path) for path in PAGES}
        self.assertEqual(len(blocks), 1)

    def test_message_and_footer_button_are_hidden_until_javascript_runs(self) -> None:
        for path in PAGES:
            page = parse_page(path)
            for element_id in ("consent", "consent-open"):
                with self.subTest(page=path.name, id=element_id):
                    matches = [t for t in page.tags if t.get("id") == element_id]
                    self.assertEqual(len(matches), 1)
                    self.assertIsNotNone(matches[0].get("hidden"))

    def test_refuse_is_as_easy_as_accept(self) -> None:
        for path in PAGES:
            buttons = [t for t in parse_page(path).find("button") if t.get("data-consent")]
            with self.subTest(page=path.name):
                self.assertEqual([b.get("data-consent") for b in buttons], ["refused", "accepted"])
                self.assertEqual(buttons[0].get("class"), buttons[1].get("class"))

    def test_message_links_to_how_google_uses_the_data(self) -> None:
        for path in PAGES:
            with self.subTest(page=path.name):
                self.assertIn("https://policies.google.com/technologies/partner-sites", self.consent_block(path))

    def test_blog_posts_load_the_scripts_in_order(self) -> None:
        for path in PAGES[1:]:
            with self.subTest(page=path.name):
                scripts = [s.get("src") for s in parse_page(path).find("script")]
                self.assertEqual(scripts, ["../assets/js/analytics.js", "../assets/js/analytics-page.js"])

    def test_private_notes_page_is_never_tracked(self) -> None:
        source = (REPO_ROOT / "blog" / "private.html").read_text(encoding="utf-8")
        for word in ("analytics", "consent", "data-track", "gtag"):
            with self.subTest(word=word):
                self.assertNotIn(word, source.lower())

    def test_consent_block_lookup_fails_on_a_page_without_it(self) -> None:
        with self.assertRaises(ValueError):
            self.consent_block(REPO_ROOT / "blog" / "private.html")


class TestHelpers(unittest.TestCase):
    """Edge cases and error handling for the helper functions."""

    def test_parse_page_rejects_wrong_type(self) -> None:
        for bad in ("index.html", None, 1):
            with self.subTest(bad=bad):
                with self.assertRaises(TypeError):
                    parse_page(bad)  # type: ignore[arg-type]

    def test_parse_page_missing_file(self) -> None:
        with self.assertRaises(FileNotFoundError):
            parse_page(REPO_ROOT / "does-not-exist.html")

    def test_resolve_external_and_mailto_return_none(self) -> None:
        page = REPO_ROOT / "index.html"
        self.assertIsNone(resolve_local_target(page, "https://github.com/amnuaym"))
        self.assertIsNone(resolve_local_target(page, "mailto:a@b.co"))

    def test_resolve_relative_and_fragment(self) -> None:
        post = REPO_ROOT / "blog" / "post-1.html"
        self.assertEqual(resolve_local_target(post, "../index.html#blog"), ((REPO_ROOT / "index.html").resolve(), "blog"))
        self.assertEqual(resolve_local_target(post, "#main"), (post, "main"))

    def test_resolve_site_url_maps_to_repo(self) -> None:
        self.assertEqual(resolve_local_target(REPO_ROOT / "index.html", SITE_URL + "images/og-card.jpg"),
                         (REPO_ROOT / "images/og-card.jpg", ""))

    def test_root_relative_link_is_flagged_missing(self) -> None:
        target = resolve_local_target(REPO_ROOT / "index.html", "/blog/post-1.html")
        self.assertFalse(target[0].is_file())

    def test_resolve_rejects_bad_input(self) -> None:
        with self.assertRaises(ValueError):
            resolve_local_target(REPO_ROOT / "index.html", "   ")
        with self.assertRaises(TypeError):
            resolve_local_target("index.html", "#a")  # type: ignore[arg-type]
        with self.assertRaises(TypeError):
            resolve_local_target(REPO_ROOT / "index.html", None)  # type: ignore[arg-type]


class TestWorkExperience(unittest.TestCase):
    """The Work Experience timeline built from the CV."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = without_i18n_keys((REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.page = parse_page(REPO_ROOT / "index.html")

    def test_years_of_experience_read_25_plus(self) -> None:
        """Owner's request 2026-12-17: "25+ years", never a flat "25 years"."""
        self.assertIn(">25+ years of making technology work for the business</h2>", self.source)
        self.assertNotRegex(self.source, r"(?<!than )(?<!\+ )\b25 years")

    def test_about_mentions_points_requested_by_owner(self) -> None:
        """Owner's request 2026-12-17: multinational career, end-to-end delivery, registered accountant, Thai regulations."""
        about = self.source.split('<section id="about"')[1].split("</section>")[0]
        for words in ("multinational companies", "end-to-end technology delivery", "registered accountant", "business regulations in Thailand"):
            with self.subTest(words=words):
                self.assertIn(words, about)

    def test_intro_paragraph_mentions_points_requested_by_owner(self) -> None:
        """Owner's request 2026-12-19: first intro paragraph names strategic management, operation management and freelance consultant, in English and Thai."""
        raw = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        lead = raw.split('data-i18n="hero.lead">')[1].split("</p>")[0]
        thai = (REPO_ROOT / "assets/js/i18n-th.js").read_text(encoding="utf-8")
        thai_lead = thai.split('"hero.lead": "')[1].split('",')[0]
        for words in ("strategic management", "operation management", "freelance consultant"):
            with self.subTest(language="en", words=words):
                self.assertIn(words, lead)
        for words in ("Strategic Management", "Operation Management", "Freelance Consultant"):
            with self.subTest(language="th", words=words):
                self.assertIn(words, thai_lead)

    def test_intro_paragraph_check_rejects_missing_words(self) -> None:
        """Negative check: a lead without the words must fail the same lookup."""
        old_lead = "leading technology strategy, governance and transformation across insurance."
        for words in ("strategic management", "operation management", "freelance consultant"):
            with self.subTest(words=words):
                self.assertNotIn(words, old_lead)

    def test_section_exists_and_is_in_navigation(self) -> None:
        self.assertIn("experience", self.page.ids())
        self.assertIn("#experience", {a.get("href") for a in self.page.find("a")})

    def test_every_role_has_dates_title_company_summary_and_tags(self) -> None:
        jobs = self.source.split('<li class="job">')[1:]
        self.assertEqual(len(jobs), 12)
        for job in jobs:
            entry = job.split("</li>\n\t\t\t\t\t<li class=\"job\">")[0]
            with self.subTest(entry=entry[:80]):
                self.assertRegex(entry, r'<p class="when"[^>]*>(?:[A-Za-z]{3} )?\d{4}')
                self.assertRegex(entry, r"<h3>[^<]{5,}</h3>")
                self.assertRegex(entry, r'<p class="org">[^<]{3,}</p>')
                summary = entry.split('<p class="summary">')[1].split("</p>")[0]
                sentences = [s for s in summary.replace("e.g.", "eg").split(". ") if s.strip()]
                self.assertTrue(2 <= len(sentences) <= 3, f"expected 2-3 sentences, got {len(sentences)}")
                self.assertGreaterEqual(entry.count("<li>"), 2, "expected at least two tags")

    def test_roles_are_newest_first(self) -> None:
        import re
        experience = self.source.split('id="experience"')[1].split("</section>")[0]
        starts = [int(y) for y in re.findall(r'<p class="when"[^>]*>(?:[A-Za-z]{3} )?(\d{4})', experience)]
        self.assertEqual(len(starts), 12)
        self.assertEqual(starts, sorted(starts, reverse=True))

    def test_career_path_is_newest_first(self) -> None:
        """The dotted career line starts at "now" (owner's request 2026-12-17), on desktop and mobile alike."""
        career = self.source.split('<section class="career"')[1].split("</section>")[0]
        self.assertIn("<ol reversed>", career)
        steps = re.findall(r"<li[^>]*>([^<]+)</li>", career)
        self.assertEqual(steps, ["Organization leader", "Team leader", "Project manager", "Solution architect", "Technical engineer"])
        self.assertRegex(career, r'<ol reversed>\s*<li class="now">Organization leader</li>')

    def test_freelance_role_requested_by_owner(self) -> None:
        """Newest role (owner's request 2026-12-17): May 2026 to now, with the owner's areas and skills."""
        experience = self.source.split('id="experience"')[1].split("</section>")[0]
        first = experience.split('<li class="job">')[1]
        self.assertIn('aria-label="May 2026 to now">May 2026 &mdash; Present</p>', first)
        self.assertIn("<h3>Freelance Consultant</h3>", first)
        for words in ("accounting and tax planning", "governance consulting to financial services", "AI harnesses"):
            with self.subTest(summary=words):
                self.assertIn(words, first)
        for tag in ("Tax planning", "Agentic Development Framework", "ITMX CFR", "SEC DA Governance", "AI Harness"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", first)

    def test_group_cto_tags_requested_by_owner(self) -> None:
        cto = self.source.split("Group Chief Technology Officer</h3>")[1].split("</ul>")[0]
        for tag in ("DevSecOps", "SEC RLA", "ISO 27001", "IT Audit", "Risk Assessment", "BCP", "IT Governance", "IFRS17",
                    "CRM", "Core Life Insurance", "Core Non-life Insurance",
                    "Acting CEO", "Acting BOD"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", cto)
        self.assertNotIn("<li>DevOps</li>", self.source)

    def test_accenture_tags_requested_by_owner(self) -> None:
        role = self.source.split("Technology Delivery Lead</h3>")[1].split("</ul>")[0]
        for tag in ("Consulting", "iOS Native App", "Agile SDLC", "Mobile banking"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", role)

    def test_nri_tags_requested_by_owner(self) -> None:
        role = self.source.split("Manager, Solutions Consulting Division</h3>")[1].split("</ul>")[0]
        for tag in ("Consulting", "ISO 27001", "Project Management", "Agile Methodology"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", role)

    def test_bumrungrad_tags_requested_by_owner(self) -> None:
        role = self.source.split("Associate Division Director, IT Operations</h3>")[1].split("</ul>")[0]
        for tag in ("Endpoint Management", "Operation Management"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", role)

    def test_axa_tags_requested_by_owner(self) -> None:
        role = self.source.split("Head of IT and CISO</h3>")[1].split("</ul>")[0]
        for tag in ("AS400", "Claim management", "Marine insurance", "Core Non-life Insurance"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", role)

    def test_fwd_tags_requested_by_owner(self) -> None:
        role = self.source.split("Head of Back-end Solutions, Technology Division</h3>")[1].split("</ul>")[0]
        for tag in ("Core Life Insurance", "Document Management System", "Payment system", "Workflow",
                    "QA COE", "BA", "PM", "Digital transformation",
                    "Real-time data service", "SSOT", "EA", "TDD", "DDD"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", role)

    def test_certifications_sit_under_the_role_held_when_earned(self) -> None:
        import re
        jobs = self.source.split('<li class="job">')[1:]
        found = {}
        for job in jobs:
            when = re.search(r'<p class="when"[^>]*>(?:[A-Za-z]{3} )?(\d{4})(?: &mdash; (?:[A-Za-z]{3} )?(\d{4}))?', job)
            start, end = int(when.group(1)), int(when.group(2) or when.group(1))
            cert_lists = re.findall(r'<ul class="certs"[^>]*>(.*?)</ul>', job, re.S)
            certs = re.findall(r'<li(?: class="has-link")?>(?:<a [^>]*>)?([^<]+?) <span class="yr">(\d{4})</span>',
                               "".join(cert_lists))
            for name, year in certs:
                with self.subTest(cert=name):
                    self.assertTrue(start <= int(year) <= end, f"{name} ({year}) outside {start}-{end}")
                    found[name] = year
        for name in ("LOMA ACS", "AWS Certified Cloud Practitioner", "ITIL Foundation",
                     "Cisco CCIE Routing and Switching", "Cisco CCNA"):
            with self.subTest(expected=name):
                self.assertIn(name, found)
        self.assertEqual(len(found), 21)

    def test_verified_certificates_link_to_their_verification_page(self) -> None:
        import re
        expected = {
            "LOMA ACS": "https://verify.loma.org/badge/E84F7B5DE2704020BE2A5060D381989C",
            "LOMA ALMI": "https://verify.loma.org/badge/E77CEE4B1381411A8F362E5DD5E80F53",
            "LOMA FLMI Level I": "https://verify.loma.org/badge/7F95906F6928474FA459472F25F646EC",
            "AWS Certified Solutions Architect – Associate":
                "https://www.credly.com/badges/fb880235-8e94-46c2-ba27-a79e11a9e2ef",
            "Cisco CCIE Routing and Switching": "https://www.credly.com/badges/f3bfe6a1-740d-4bb1-8a6b-c91b5091d94b",
            "Automation Anywhere Solution Architect (v11)": "https://certificates.automationanywhere.com/l894mjmd",
            "Columbia+ AI Cybersecurity and Governance":
                "https://badges.plus.columbia.edu/ad496b60-b910-4f33-baaf-22fe3800fa29",
            "Anthropic Claude 101": "https://verify.skilljar.com/c/zn656gvogsnw",
        }
        items = re.findall(r'<li class="has-link">(.*?)</li>', self.source, re.S)
        linked = {}
        for item in items:
            name = re.search(r'<a [^>]*>([^<]+?) <span class="yr">', item).group(1)
            linked[name] = item
        self.assertEqual(set(linked), set(expected))
        for name, url in expected.items():
            item = linked[name]
            with self.subTest(cert=name):
                self.assertIn(f'href="{url}"', item)
                self.assertIn('target="_blank"', item)
                self.assertIn('rel="noopener noreferrer"', item)
                self.assertIn('class="cert-icon"', item)
                self.assertIn('role="img"', item)
                self.assertIn('aria-label="opens in a new tab"', item)
                self.assertNotIn("verify,", item)
                self.assertNotIn("visually-hidden", item)
                self.assertIn('style="display:inline-block;vertical-align:-1px"', item)

    def test_certificates_without_a_working_link_stay_plain(self) -> None:
        for name in ("ITIL Foundation", "UiPath RPA Developer Advanced", "UiPath Solution Architect",
                     "AWS Certified Cloud Practitioner"):
            with self.subTest(cert=name):
                self.assertIn(f"<li>{name} <span class=\"yr\">", self.source)

    def test_automation_anywhere_listed_once_as_the_2019_update(self) -> None:
        self.assertNotIn('<li>Automation Anywhere <span class="yr">2018</span></li>', self.source)
        self.assertEqual(self.source.count("Automation Anywhere Solution Architect (v11)"), 1)

    def test_stylesheet_link_has_version_so_browsers_fetch_the_new_copy(self) -> None:
        self.assertIn('href="assets/css/site.css?v=', self.source)

    def test_no_linked_certificate_uses_plain_http(self) -> None:
        import re
        for item in re.findall(r'<li class="has-link">(.*?)</li>', self.source, re.S):
            with self.subTest(item=item[:60]):
                self.assertNotIn('href="http://', item)

    def test_no_private_contact_details_from_cv(self) -> None:
        self.assertNotIn("+66", self.source)
        self.assertNotIn("yahoo.com", self.source)


class TestDesignTokens(unittest.TestCase):
    """Light theme colours and readable font weights requested by the owner."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.css = (REPO_ROOT / "assets" / "css" / "site.css").read_text(encoding="utf-8")

    def test_requested_palette(self) -> None:
        for token in ("--mist: #F8FAFC;", "--paper: #FFFFFF;", "--line: #E2E8F0;",
                      "--ink: #0F172A;", "--body: #334155;", "--slate: #475569;"):
            with self.subTest(token=token):
                self.assertIn(token, self.css)

    def test_no_thin_or_extra_bold_weights(self) -> None:
        import re
        weights = {int(w) for w in re.findall(r"font-weight:\s*(\d{3})", self.css)}
        self.assertTrue(weights, "expected explicit font weights")
        self.assertTrue(weights <= {400, 500, 600}, f"unexpected weights: {sorted(weights)}")

    def test_text_colours_meet_wcag_aa_contrast(self) -> None:
        pairs = (("#0F172A", "#F8FAFC"), ("#334155", "#F8FAFC"), ("#475569", "#F8FAFC"),
                 ("#475569", "#FFFFFF"), ("#0B6E5F", "#F8FAFC"), ("#08574B", "#E1EFEC"), ("#FFFFFF", "#0B6E5F"))
        for fg, bg in pairs:
            with self.subTest(fg=fg, bg=bg):
                self.assertGreaterEqual(contrast_ratio(fg, bg), 4.5)

    def test_contrast_ratio_edge_cases(self) -> None:
        self.assertAlmostEqual(contrast_ratio("#000000", "#FFFFFF"), 21.0, places=2)
        self.assertAlmostEqual(contrast_ratio("#777777", "#777777"), 1.0, places=5)
        for bad in ("#FFF", "000000", "#GGGGGG", "", None):
            with self.subTest(bad=bad):
                with self.assertRaises((TypeError, ValueError)):
                    contrast_ratio(bad, "#FFFFFF")  # type: ignore[arg-type]


def contrast_ratio(foreground: str, background: str) -> float:
    """
    WCAG 2.x contrast ratio between two #RRGGBB colours.

    Raises:
        TypeError: if a colour is not a string.
        ValueError: if a colour is not in #RRGGBB form.
    """
    def luminance(colour: str) -> float:
        if not isinstance(colour, str):
            raise TypeError("colour must be a string")
        if len(colour) != 7 or not colour.startswith("#"):
            raise ValueError(f"colour must look like #RRGGBB, got {colour!r}")
        channels = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        linear = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

    lighter, darker = sorted((luminance(foreground), luminance(background)), reverse=True)
    return (lighter + 0.05) / (darker + 0.05)


class TestEducation(unittest.TestCase):
    """The Education timeline, built from the CV in the same style as Work Experience."""

    EXPECTED = (
        ("2019", "2021", "Bachelor of Accounting", "University of the Thai Chamber of Commerce", "3.37"),
        ("2008", "2010", "Master of Business Administration (MBA)", "Rangsit University", "3.92"),
        ("1996", "2000", "Electrical Engineering", "Thammasat University", "3.07"),
    )

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = without_i18n_keys((REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.page = parse_page(REPO_ROOT / "index.html")
        parts = cls.source.split('<section id="education"')
        if len(parts) != 2:
            raise AssertionError(f"expected exactly one education section, found {len(parts) - 1}")
        cls.section = parts[1].split("</section>")[0]
        cls.entries = cls.section.split('<li class="job school">')[1:]

    def test_section_exists_and_is_in_navigation_after_experience(self) -> None:
        self.assertIn("education", self.page.ids())
        hrefs = [a.get("href") for a in self.page.find("a")]
        self.assertIn("#education", hrefs)
        self.assertEqual(hrefs.index("#education"), hrefs.index("#experience") + 1)

    def test_section_sits_between_experience_and_blog(self) -> None:
        order = [self.source.index(f'<section id="{name}"') for name in ("experience", "education", "blog")]
        self.assertEqual(order, sorted(order))

    def test_uses_the_same_timeline_layout_as_work_experience(self) -> None:
        self.assertIn('<ol class="jobs schools">', self.section)
        self.assertEqual(len(self.entries), len(self.EXPECTED))

    def test_degrees_match_the_cv_newest_first(self) -> None:
        for entry, (start, end, degree, school, gpa) in zip(self.entries, self.EXPECTED):
            with self.subTest(degree=degree):
                self.assertIn(f'<p class="when" aria-label="{start} to {end}">{start} &mdash; {end}</p>', entry)
                self.assertIn(f"<h3>{degree}</h3>", entry)
                self.assertIn(f'<p class="org">{school}</p>', entry)
                self.assertIn("GPA", entry)
                self.assertIn(f"{gpa} out of 4", entry)

    def test_every_entry_has_a_two_to_three_sentence_summary_and_tags(self) -> None:
        for entry in self.entries:
            with self.subTest(entry=entry[:80]):
                summary = entry.split('<p class="summary">')[1].split("</p>")[0]
                sentences = [s for s in summary.split(". ") if s.strip()]
                self.assertTrue(2 <= len(sentences) <= 3, f"expected 2-3 sentences, got {len(sentences)}")
                tags = entry.split('<ul class="tags"')[1].split("</ul>")[0]
                self.assertGreaterEqual(tags.count("<li>"), 2, "expected at least two tags")

    def test_intro_is_not_limited_to_bangkok(self) -> None:
        """Owner's request 2026-12-17: mention international certifications and US study, not only Bangkok."""
        intro = self.source.split('<h2 id="education-title">')[1].split("</p>")[0]
        self.assertNotIn("Bangkok", intro)
        self.assertIn("international certifications", intro)
        self.assertIn("United States", intro)

    def test_engineering_tags_requested_by_owner(self) -> None:
        engineering = self.entries[2].split('<ul class="tags"')[1].split("</ul>")[0]
        for tag in ("Microwave", "Radio Frequency Management", "Mobile Networking", "High-Speed Backbone Connection"):
            with self.subTest(tag=tag):
                self.assertIn(f"<li>{tag}</li>", engineering)

    def test_education_entries_do_not_change_the_work_experience_count(self) -> None:
        self.assertEqual(self.source.count('<li class="job">'), 12)


class TestVolunteering(unittest.TestCase):
    """Owner's request 2026-12-19: Volunteering section below Education, same timeline style."""

    EXPECTED = (
        ("October 2026 to now", "Oct 2026 &mdash; Present", "Board Member", "Kanchanaburi Province Squash Club", "Sport promotion"),
        ("June 2012 to now", "Jun 2012 &mdash; Present", "Board Member", "Thailand Squash Rackets Association (TSRA)", "Health"),
        ("November 2025 to December 2025", "Nov 2025 &mdash; Dec 2025", "Competition Manager, Squash, 33rd SEA Games Bangkok", "Thailand Squash Rackets Association (TSRA)", "Arts and Culture"),
        ("January 2018 to December 2018", "Jan 2018 &mdash; Dec 2018", "IT Steering Committee Member", "Thammasat University", "Science and Technology"),
    )

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = without_i18n_keys((REPO_ROOT / "index.html").read_text(encoding="utf-8"))
        cls.page = parse_page(REPO_ROOT / "index.html")
        parts = cls.source.split('<section id="volunteering"')
        if len(parts) != 2:
            raise AssertionError(f"expected exactly one volunteering section, found {len(parts) - 1}")
        cls.section = parts[1].split("</section>")[0]
        cls.entries = cls.section.split('<li class="job volunteer">')[1:]

    def test_section_is_in_navigation_right_after_education(self) -> None:
        self.assertIn("volunteering", self.page.ids())
        hrefs = [a.get("href") for a in self.page.find("a")]
        self.assertEqual(hrefs.index("#volunteering"), hrefs.index("#education") + 1)

    def test_section_sits_between_education_and_blog(self) -> None:
        order = [self.source.index(f'<section id="{name}"') for name in ("education", "volunteering", "blog")]
        self.assertEqual(order, sorted(order))

    def test_entries_match_the_owner_list(self) -> None:
        self.assertEqual(len(self.entries), len(self.EXPECTED))
        for entry, (label, when, title, org, cause) in zip(self.entries, self.EXPECTED):
            with self.subTest(title=title):
                self.assertIn(f'<p class="when" aria-label="{label}">{when}</p>', entry)
                self.assertIn(f"<h3>{title}</h3>", entry)
                self.assertIn(f'<p class="org">{org}</p>', entry)
                self.assertIn(f"<li>{cause}</li>", entry)

    def test_every_entry_has_a_two_sentence_explanation_and_tags(self) -> None:
        for entry in self.entries:
            with self.subTest(entry=entry[:80]):
                summary = entry.split('<p class="summary">')[1].split("</p>")[0]
                sentences = [s for s in summary.split(". ") if s.strip()]
                self.assertEqual(len(sentences), 2)
                tags = entry.split('<ul class="tags"')[1].split("</ul>")[0]
                self.assertGreaterEqual(tags.count("<li>"), 3)

    def test_sea_games_details_kept(self) -> None:
        matches = [e for e in self.entries if "33rd SEA Games" in e]
        self.assertEqual(len(matches), 1, "expected exactly one SEA Games entry")
        sea = matches[0]
        for words in ("Southeast Asian Games", "National Olympic Committee of Thailand (NOCT)", "Technical Delegates", "three squash events", "medal ceremony"):
            with self.subTest(words=words):
                self.assertIn(words, sea)

    def test_volunteer_entries_do_not_change_other_counts(self) -> None:
        self.assertEqual(self.source.count('<li class="job">'), 12)
        self.assertEqual(self.source.count('<li class="job school">'), 3)

    def test_section_lookup_fails_on_a_page_without_it(self) -> None:
        """Negative check: the split used above finds nothing on a page with no section."""
        self.assertEqual(len("<main></main>".split('<section id="volunteering"')), 1)


class TestLanguageSwitch(unittest.TestCase):
    """English / Thai switch: English loads first, switch sits in the top header, blog stays English."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.source = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
        cls.page = parse_page(REPO_ROOT / "index.html")
        cls.header = cls.source.split('<header class="site-header">')[1].split("</header>")[0]

    def test_page_is_english_by_default(self) -> None:
        self.assertIn('<html lang="en">', self.source)
        english = [b for b in self.page.find("button") if b.get("data-lang") == "en"]
        self.assertEqual(len(english), 1)
        self.assertEqual(english[0].get("aria-pressed"), "true")

    def test_switch_is_in_the_top_header_with_both_languages(self) -> None:
        self.assertIn('class="lang-switch"', self.header)
        buttons = [b for b in self.page.find("button") if b.get("class") == "lang-option"]
        self.assertEqual([b.get("data-lang") for b in buttons], ["en", "th"])
        self.assertEqual([b.get("lang") for b in buttons], ["en", "th"])
        for button in buttons:
            with self.subTest(language=button.get("data-lang")):
                self.assertEqual(button.get("type"), "button")
                self.assertIn(button.get("aria-pressed"), ("true", "false"))
                self.assertTrue(button.get("aria-label"))

    def test_switch_is_hidden_until_javascript_runs(self) -> None:
        groups = [t for t in self.page.find("div") if t.get("class") == "lang-switch"]
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0].get("role"), "group")
        self.assertIsNotNone(groups[0].get("hidden"))

    def test_blog_section_is_marked_english_only(self) -> None:
        sections = [t for t in self.page.find("section") if t.get("id") == "blog"]
        self.assertEqual(len(sections), 1)
        self.assertEqual(sections[0].get("lang"), "en")
        self.assertIn("The blog is in English only.", self.page.text)

    def test_every_blog_page_says_english_only_in_both_languages(self) -> None:
        for path in (REPO_ROOT / "blog" / "post-1.html", REPO_ROOT / "blog" / "post-2.html", REPO_ROOT / "blog" / "private.html"):
            with self.subTest(page=path.name):
                source = path.read_text(encoding="utf-8")
                self.assertIn('<html lang="en">', source)
                self.assertIn('<p class="lang-note"><span class="lang-badge">EN</span> English only', source)
                self.assertRegex(source, r'<span lang="th">[\u0E00-\u0E7F ]+</span>')

    def test_language_switch_styles_exist(self) -> None:
        css = (REPO_ROOT / "assets" / "css" / "site.css").read_text(encoding="utf-8")
        for selector in (".lang-switch", ".lang-option[aria-pressed=\"true\"]", ".lang-option:focus-visible", "html:lang(th)"):
            with self.subTest(selector=selector):
                self.assertIn(selector, css)

    def test_without_i18n_keys_helper(self) -> None:
        self.assertEqual(without_i18n_keys('<p class="a" data-i18n="x.y">Hi</p>'), '<p class="a">Hi</p>')
        self.assertEqual(without_i18n_keys('<b data-i18n-attr="title:a.b" title="t">'), '<b title="t">')
        self.assertEqual(without_i18n_keys(""), "")
        with self.assertRaises(TypeError):
            without_i18n_keys(None)  # type: ignore[arg-type]


if __name__ == "__main__":
    unittest.main()
