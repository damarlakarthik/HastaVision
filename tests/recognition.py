import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--no-sandbox"])
    page = browser.new_page()
    page.route("https://**", lambda route: route.abort())
    page.goto("http://127.0.0.1:8129/recognize.html#upload")
    page.evaluate("""() => {
        window.pending = [];
        const original = window.fetch;
        window.fetch = (url, options) => url !== '/api/predict' ? original(url, options) :
            new Promise(resolve => pending.push(i => resolve(Response.json({
                probs: Array.from({length:27}, (_, n) => +(n === i))
            }))));
    }""")
    for i in [1, 2]:
        page.set_input_files("#file", f"static/photos/{i}.webp")
        page.wait_for_function(f"pending.length === {i}")
    page.evaluate("pending[1](18)")
    expect(page.locator("#name")).to_have_text("Pataka")
    page.evaluate("pending[0](0)")
    expect(page.locator("#name")).to_have_text("Pataka")
    page.click("#tab-live")
    page.evaluate("""() => {
        navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
            window.grant = () => resolve({getTracks: () => [{stop: () => window.released = true}]});
        });
    }""")
    page.click("#camBtn")
    page.click("#tab-upload")
    page.evaluate("grant()")
    page.wait_for_function("window.released === true")
    # One selection per image, with the real model and no external tracker.
    page.goto("http://127.0.0.1:8129/practice.html?id=8#upload")
    page.wait_for_selector("#lesson select")
    for photo, label in [(8, "Shukatunda"), (20, "Alapadma"), (27, "Tamrachuda")]:
        with page.expect_response("**/api/predict"):
            page.set_input_files("#file", f"static/photos/{photo}.webp")
        expect(page.locator("#name")).to_have_text(label)
        expect(page.locator("#resultBody")).to_be_visible()
        expect(page.locator("#feedback")).to_contain_text("Matched!" if photo == 8 else label)

    # A delayed tracker must see the first upload too.
    page.route("**/vision_bundle.mjs", lambda route: route.fulfill(
        content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"},
        body="""
        export const FilesetResolver = {forVisionTasks: async () => ({})};
        export const HandLandmarker = {
          HAND_CONNECTIONS: [],
          createFromOptions: async (_, opts) => {
            if (opts.runningMode === 'IMAGE') await new Promise(r => window.ready = r);
            return {detect(img) {
              (window.inputs ??= []).push(img);
              return {landmarks: [[{x:.2,y:.2},{x:.8,y:.8}]]};
            }};
          }
        };
        """))
    page.goto("http://127.0.0.1:8129/recognize.html#upload")
    page.wait_for_function("!!window.ready")
    for photo in [8, 20]:
        with page.expect_response("**/api/predict") as response:
            page.set_input_files("#file", f"static/photos/{photo}.webp")
            if photo == 8:
                page.wait_for_selector("#upStage")
                page.evaluate("ready()")
        label = response.value.json()["top"][0]["label"]
        expect(page.locator("#name")).to_have_text(label)
        assert page.evaluate("inputs.at(-1) === document.querySelector('#upImg')")
    assert page.evaluate("new Set(inputs).size === 2")
    browser.close()
