"""Browser check for the take-home check page: local-folder scan, GitHub path against a mocked API, and no HTML injection.
Serves public/ locally and applies the CSP from public/_headers. Run: python3 tools/test_take_home_check_browser.py"""
import functools, http.server, json, re, tempfile, threading
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
FIX = Path(__file__).resolve().parent / "fixtures" / "take-home"
CSP = re.search(r"/play/take-home-check/\*\n\s+Content-Security-Policy: ([^\n]+)", (ROOT / "_headers").read_text()).group(1)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP); super().end_headers()


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/play/take-home-check/"
    errors, outside = [], []
    with tempfile.TemporaryDirectory() as tmp:
        evil = Path(tmp) / "evil-repo"; (evil / ".vscode").mkdir(parents=True)
        # Inert text that would execute if the page ever rendered repo content as HTML.
        (evil / ".vscode" / "tasks.json").write_text('{"tasks":[{"command":"<img src=x onerror=window.__pwned=1>","runOptions":{"runOn":"folderOpen"}}]}')
        (evil / "package.json").write_text('{"scripts":{"postinstall":"<script>window.__pwned=1</script>"}}')
        with sync_playwright() as p:
            browser = p.chromium.launch(); page = browser.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "status of 403" not in m.text else None)
            page.on("request", lambda r: outside.append(r.url) if not r.url.startswith(base[:base.index("/play")]) and not r.url.startswith("data:") else None)
            page.goto(base, wait_until="networkidle")
            assert page.locator("#rules li").count() >= 15 and page.locator("#source-list a").count() >= 4
            # Local folder
            page.locator("#folder").set_input_files(str(FIX / "malicious"))
            page.wait_for_selector("#results:not([hidden])")
            text = page.locator("#results").inner_text()
            assert "things to look at" in text and ".vscode/tasks.json:4" in text, text[:400]
            assert page.locator("details.rule").count() >= 10
            page.locator("#folder").set_input_files(str(FIX / "clean"))
            expect(page.locator("#verdict")).to_have_attribute("data-level", "none")
            assert "not a guarantee" in page.locator("#verdict").inner_text()
            expect(page.locator("#status")).to_contain_text("Nothing was uploaded")
            # Hostile content stays text
            page.locator("#folder").set_input_files(str(evil))
            expect(page.locator("#verdict")).to_have_attribute("data-level", "high")
            assert page.evaluate("window.__pwned") is None
            assert page.locator("#findings img, #findings script").count() == 0
            assert "<img src=x" in page.locator("#findings").inner_text()
            # GitHub path against a mocked API
            def gh(route):
                url = route.request.url
                hdr = {"access-control-allow-origin": "*", "content-type": "application/json", "x-ratelimit-remaining": "55"}
                if url.endswith("/repos/o/r"): route.fulfill(headers=hdr, body=json.dumps({"default_branch": "main"}))
                elif "/git/trees/" in url: route.fulfill(headers=hdr, body=json.dumps({"truncated": False, "tree": [
                    {"path": ".vscode/tasks.json", "type": "blob", "size": 90}, {"path": "package.json", "type": "blob", "size": 60}, {"path": "run.exe", "type": "blob", "size": 5}]}))
                elif url.endswith("/.vscode/tasks.json"): route.fulfill(headers={"access-control-allow-origin": "*"}, body='{"tasks":[{"runOptions":{"runOn":"folderOpen"}}]}')
                elif url.endswith("/package.json"): route.fulfill(headers={"access-control-allow-origin": "*"}, body='{"name":"x"}')
                else: route.fulfill(status=404, headers={"access-control-allow-origin": "*"}, body="")
            page.route("https://api.github.com/**", gh); page.route("https://raw.githubusercontent.com/**", gh)
            page.fill("#gh-url", "https://github.com/o/r"); page.click("#gh-go")
            expect(page.locator("#status")).to_contain_text("Done.")
            out = page.locator("#results").inner_text()
            assert "VS Code task that runs when you open the folder" in out and "run.exe" in out, out[:300]
            # Rate limit message
            page.unroute("https://api.github.com/**")
            page.route("https://api.github.com/**", lambda r: r.fulfill(status=403, headers={"access-control-allow-origin": "*", "x-ratelimit-reset": "1900000000"}, body="{}"))
            page.click("#gh-go")
            expect(page.locator("#status")).to_contain_text("60 requests")
            browser.close()
    server.shutdown()
    assert not errors, errors
    assert all(u.startswith(("https://api.github.com/", "https://raw.githubusercontent.com/")) for u in outside), outside
    assert len(outside) <= 6
    print("take-home-check browser test passed")


if __name__ == "__main__":
    main()
