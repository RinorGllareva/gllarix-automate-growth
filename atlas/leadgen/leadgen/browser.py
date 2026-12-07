"""The real, visible browser: Playwright persistent context, human-like pauses, consent and captcha handling.

Never bypasses bot protection: a captcha or block page is logged and left for a person to solve in the open
window. If it isn't solved within captcha_wait_seconds, the source is skipped (SourceBlocked).
"""

from __future__ import annotations

import random
import re
import time
from pathlib import Path
from typing import Callable

from playwright.sync_api import BrowserContext, Page, sync_playwright

from .config import BrowserCfg, ScrapeCfg

BLOCK_URL = re.compile(r"(google\.[a-z.]+/sorry/|/captcha|captcha-delivery|/challenge|perimeterx|px-captcha)", re.I)
BLOCK_TEXT = re.compile(
    r"(unusual traffic from your computer|our systems have detected unusual traffic|verify you are (a )?human|"
    r"are you a robot|please complete the security check|access to this page has been denied|"
    r"we just need to make sure you('| a)re not a robot|hcaptcha|recaptcha)",
    re.I,
)
REJECT_CONSENT = ["Reject all", "Alle ablehnen", "Tout refuser", "Rifiuta tutto", "Rechazar todo", "Alles afwijzen", "Odrzuć wszystko"]


class SourceBlocked(Exception):
    """A captcha or block page wasn't cleared in time: skip this source."""


class Cancelled(Exception):
    """The job was cancelled."""


class Browser:
    """One visible browser for one job. Use as a context manager."""

    def __init__(self, cfg: BrowserCfg, scrape: ScrapeCfg, root: Path, log: Callable[[str], None] = print, cancelled: Callable[[], bool] = lambda: False) -> None:
        self.cfg, self.scrape, self.root = cfg, scrape, root
        self.log, self.cancelled = log, cancelled
        self._pw = None
        self.context: BrowserContext | None = None

    def __enter__(self) -> "Browser":
        self._pw = sync_playwright().start()
        profile = Path(self.cfg.profile_dir)
        profile = profile if profile.is_absolute() else self.root / profile
        args: list[str] = []  # deliberately no stealth / fingerprint flags
        if self.cfg.extensions:
            exts = ",".join(str(Path(e).resolve()) for e in self.cfg.extensions)
            args += [f"--disable-extensions-except={exts}", f"--load-extension={exts}"]
        kwargs: dict = {
            "user_data_dir": str(profile),
            "headless": self.cfg.headless,
            "locale": self.cfg.locale,
            "viewport": {"width": 1280, "height": 900},
            "args": args,
        }
        if self.cfg.executable_path:
            kwargs["executable_path"] = self.cfg.executable_path
        elif self.cfg.channel:
            kwargs["channel"] = self.cfg.channel
        self.context = self._pw.chromium.launch_persistent_context(**kwargs)
        self.context.set_default_timeout(30_000)
        return self

    def __exit__(self, *exc) -> None:
        try:
            if self.context:
                self.context.close()
        finally:
            if self._pw:
                self._pw.stop()

    # ------------------------------------------------------------ helpers

    def page(self) -> Page:
        assert self.context is not None
        return self.context.pages[0] if self.context.pages else self.context.new_page()

    def new_page(self) -> Page:
        assert self.context is not None
        return self.context.new_page()

    def check_cancel(self) -> None:
        if self.cancelled():
            raise Cancelled()

    def pause(self, scale: float = 1.0) -> None:
        """A random, human-like pause between actions (configurable range)."""
        self.check_cancel()
        time.sleep(random.uniform(self.scrape.delay_min, self.scrape.delay_max) * scale)

    def goto(self, page: Page, url: str) -> None:
        self.check_cancel()
        page.goto(url, wait_until="domcontentloaded")
        self.handle_consent(page)
        self.wait_if_blocked(page)

    def handle_consent(self, page: Page) -> None:
        """Google's cookie screen: choose "Reject all" (the choice is remembered in the profile)."""
        if "consent." not in page.url and not page.locator("form[action*='consent']").count():
            return
        for label in REJECT_CONSENT:
            btn = page.get_by_role("button", name=label)
            if btn.count():
                self.log("Cookie consent: choosing \"Reject all\".")
                btn.first.click()
                page.wait_for_load_state("domcontentloaded")
                self.pause(0.5)
                return

    def blocked_state(self, page: Page) -> bool | None:
        """True if a captcha / block page shows, False if not, None if the page can't be read right now."""
        if page.is_closed():
            raise SourceBlocked("the browser window was closed")
        if BLOCK_URL.search(page.url) or any(BLOCK_URL.search(f.url) for f in page.frames):
            return True
        try:
            text = page.evaluate("() => (document.body ? document.body.innerText : '').slice(0, 4000)")
            if BLOCK_TEXT.search(text or ""):
                return True
            return bool(page.locator("iframe[src*='captcha'], iframe[title*='captcha' i], #px-captcha").count())
        except Exception:  # noqa: BLE001 - page navigating or closed
            if page.is_closed():
                raise SourceBlocked("the browser window was closed") from None
            return None

    def is_blocked(self, page: Page) -> bool:
        return bool(self.blocked_state(page))

    def wait_if_blocked(self, page: Page) -> None:
        """If a captcha / block page shows, wait for a person to solve it in the window, then continue or give up."""
        if not self.is_blocked(page):
            return
        wait = self.cfg.captcha_wait_seconds
        if self.cfg.headless:
            raise SourceBlocked(f"blocked at {page.url[:120]} (headless: nobody can solve the captcha)")
        self.log(f"Captcha or block page at {page.url[:120]}. Solve it in the browser window; waiting up to {wait} s.")
        try:
            page.bring_to_front()
        except Exception:  # noqa: BLE001
            pass
        deadline = time.monotonic() + wait
        clear = 0
        while time.monotonic() < deadline:
            self.check_cancel()
            time.sleep(2)
            state = self.blocked_state(page)
            clear = clear + 1 if state is False else 0
            if clear >= 2:  # two clean reads in a row, not a page mid-navigation
                self.log("Captcha cleared, continuing.")
                self.pause()
                return
        raise SourceBlocked(f"still blocked after {wait} s at {page.url[:120]}")
