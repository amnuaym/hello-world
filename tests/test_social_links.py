"""
Unit tests for the social media links shown in the sidebar of index.html.

They parse the real page with the Python standard library HTML parser
(no external dependencies, no mocks) and check that:
  * the X (formerly Twitter) link has been removed, and
  * the remaining social links (LinkedIn, GitHub, Facebook, Email) are still there.
"""

from html.parser import HTMLParser
from pathlib import Path
from typing import Final, List, Optional, Tuple
import unittest


# Repository root and the page under test.
REPO_ROOT: Final[Path] = Path(__file__).resolve().parent.parent
INDEX_PAGE: Final[Path] = REPO_ROOT / "index.html"

# Host names and icon classes that mean "an X / Twitter link".
X_HOSTS: Final[Tuple[str, ...]] = ("x.com", "twitter.com")
X_ICON_CLASSES: Final[Tuple[str, ...]] = ("fa-x-twitter", "fa-twitter")

# Social links that must stay on the page: (label text, link start).
EXPECTED_LINKS: Final[Tuple[Tuple[str, str], ...]] = (
    ("LinkedIn", "https://linkedin.com/"),
    ("GitHub", "https://github.com/"),
    ("Facebook", "https://facebook.com/"),
    ("Email", "mailto:"),
)


class SocialIconsParser(HTMLParser):
    """Collect (href, class, label) for every link inside <ul class="social">.

    The label is the link's aria-label when present, otherwise its visible text.
    """

    def __init__(self) -> None:
        super().__init__()
        self._list_depth: int = 0  # >0 while inside the icons list
        self._current_link: Optional[Tuple[str, str]] = None
        self._current_text: List[str] = []
        self._current_label: str = ""
        self.links: List[Tuple[str, str, str]] = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        attributes = {name: (value or "") for name, value in attrs}
        if tag == "ul":
            if self._list_depth > 0 or "social" in attributes.get("class", "").split():
                self._list_depth += 1
        elif tag == "a" and self._list_depth > 0:
            self._current_link = (attributes.get("href", ""), attributes.get("class", ""))
            self._current_label = attributes.get("aria-label", "")
            self._current_text = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "ul" and self._list_depth > 0:
            self._list_depth -= 1
        elif tag == "a" and self._current_link is not None:
            href, css_class = self._current_link
            label = self._current_label or "".join(self._current_text).strip()
            self.links.append((href, css_class, label))
            self._current_link = None

    def handle_data(self, data: str) -> None:
        if self._current_link is not None:
            self._current_text.append(data)


def extract_social_links(html_text: str) -> Tuple[Tuple[str, str, str], ...]:
    """
    Return every (href, class, label) link found in the social icons list.

    Raises:
        TypeError: if html_text is not a string.
        ValueError: if html_text is empty or has no social icons list.
    """
    if not isinstance(html_text, str):
        raise TypeError(f"Expected html_text as str, got {type(html_text).__name__}")
    if not html_text.strip():
        raise ValueError("html_text is empty")
    parser = SocialIconsParser()
    parser.feed(html_text)
    parser.close()
    if not parser.links:
        raise ValueError('No links found inside <ul class="social">')
    return tuple(parser.links)


def is_x_link(href: str, css_class: str) -> bool:
    """True when a link points to X / Twitter by host name or by icon class."""
    lowered_href = href.lower()
    host_match = any(
        f"//{host}" in lowered_href or f"//www.{host}" in lowered_href for host in X_HOSTS
    )
    class_match = any(name in css_class.split() for name in X_ICON_CLASSES)
    return host_match or class_match


class TestSocialLinksOnRealPage(unittest.TestCase):
    """Checks against the real index.html file."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.links = extract_social_links(INDEX_PAGE.read_text(encoding="utf-8"))

    def test_x_link_is_removed(self) -> None:
        x_links = [link for link in self.links if is_x_link(link[0], link[1])]
        self.assertEqual(x_links, [], f"X / Twitter link still present: {x_links}")

    def test_no_label_named_x_or_twitter(self) -> None:
        labels = {label.lower() for _, _, label in self.links}
        self.assertNotIn("x", labels)
        self.assertNotIn("twitter", labels)

    def test_other_social_links_are_kept(self) -> None:
        for label, href_start in EXPECTED_LINKS:
            with self.subTest(label=label):
                matches = [l for l in self.links if l[2] == label and l[0].startswith(href_start)]
                self.assertEqual(len(matches), 1, f"Expected exactly one {label} link")

    def test_exact_number_of_social_links(self) -> None:
        self.assertEqual(len(self.links), len(EXPECTED_LINKS))


class TestHelpersEdgeCases(unittest.TestCase):
    """Edge cases and error handling for the helper functions."""

    def test_detects_x_by_host(self) -> None:
        self.assertTrue(is_x_link("https://x.com/someone", ""))
        self.assertTrue(is_x_link("https://www.twitter.com/someone", ""))
        self.assertTrue(is_x_link("HTTPS://X.COM/Someone", ""))

    def test_detects_x_by_icon_class(self) -> None:
        self.assertTrue(is_x_link("#", "fa-brands fa-x-twitter"))

    def test_does_not_flag_similar_hosts(self) -> None:
        self.assertFalse(is_x_link("https://linkedin.com/in/x.com", "fa-brands fa-linkedin-in"))
        self.assertFalse(is_x_link("https://box.com/file", ""))
        self.assertFalse(is_x_link("", ""))

    def test_extract_finds_x_link_in_sample(self) -> None:
        sample = (
            '<ul class="social"><li><a href="https://x.com/a" class="fa-brands fa-x-twitter">'
            '<span class="label">X</span></a></li></ul>'
        )
        links = extract_social_links(sample)
        self.assertEqual(links, (("https://x.com/a", "fa-brands fa-x-twitter", "X"),))

    def test_extract_ignores_links_outside_icons_list(self) -> None:
        sample = '<a href="https://x.com/a">X</a><ul class="social"><li><a href="mailto:a@b">Email</a></li></ul>'
        self.assertEqual(extract_social_links(sample), (("mailto:a@b", "", "Email"),))

    def test_wrong_type_raises_type_error(self) -> None:
        for bad in (None, 123, b"<ul></ul>", ["<ul>"]):
            with self.subTest(bad=bad):
                with self.assertRaises(TypeError):
                    extract_social_links(bad)  # type: ignore[arg-type]

    def test_empty_text_raises_value_error(self) -> None:
        for bad in ("", "   ", "\n\t"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    extract_social_links(bad)

    def test_aria_label_is_used_as_label(self) -> None:
        sample = '<ul class="social"><li><a href="https://github.com/a" aria-label="GitHub"><svg></svg></a></li></ul>'
        self.assertEqual(extract_social_links(sample), (("https://github.com/a", "", "GitHub"),))

    def test_page_without_icons_list_raises_value_error(self) -> None:
        with self.assertRaises(ValueError):
            extract_social_links("<html><body><ul><li><a href='#'>a</a></li></ul></body></html>")


if __name__ == "__main__":
    unittest.main()
