import { strict as assert } from "assert";
import { css, html, javascript, parseHtmlDoc } from "../../langs/index.ts";
import type { Result } from "../../langs/types.ts";

function expectOk<T>(result: Result<T>): T {
    if (result.kind === "Err") {
        throw new Error(result.error);
    }

    return result.value;
}

function expectErr<T>(result: Result<T>): string {
    if (result.kind === "Ok") {
        throw new Error("Expected parsing to fail");
    }

    return result.error;
}

export function testParseEmbeddedLanguages() {
    const result = expectOk(
        parseHtmlDoc(
            `<html><head><STYLE media="screen">p { color: red; }</STYLE>` +
                `<style>.box { width: 1px; }</style></head><body>` +
                `<p>Hello</p><script>const x = 1;</script>` +
                `<script type="module">export const y = 2;</script></body></html>`,
        ),
    );

    assert.deepEqual(result.css, [
        expectOk(css.parse("p { color: red; }")),
        expectOk(css.parse(".box { width: 1px; }")),
    ]);
    assert.deepEqual(result.js, [
        expectOk(javascript.parse("const x = 1;")),
        expectOk(javascript.parse("export const y = 2;")),
    ]);
    assert.deepEqual(
        result.html,
        expectOk(
            html.parse("<html><head></head><body><p>Hello</p></body></html>"),
        ),
    );
}

export function testParsePreservesNonEmbeddedResources() {
    const input =
        `<link rel="stylesheet" href="app.css">` +
        `<script src="app.js"></script>` +
        `<script type="application/json">{"a": 1}</script>` +
        `<style type="text/other">not css</style><p>Hi</p>`;
    const result = expectOk(parseHtmlDoc(input));

    assert.deepEqual(result.css, []);
    assert.deepEqual(result.js, []);
    assert.deepEqual(result.html, expectOk(html.parse(input)));
}

export function testParseReportsEmbeddedScriptError() {
    const error = expectErr(
        parseHtmlDoc(
            "<script>const value = ;</script><script>const valid = 1;</script>",
        ),
    );

    assert.equal(error, expectErr(javascript.parse("const value = ;")));
}

export function testParseEmptyTagsAndMimeTypes() {
    const result = expectOk(
        parseHtmlDoc(
            `<style type="TEXT/CSS"></style>` +
                `<script type="application/javascript"></script>` +
                `<script type="text/plain">not javascript</script>`,
        ),
    );

    assert.deepEqual(result.css, [expectOk(css.parse(""))]);
    assert.deepEqual(result.js, [expectOk(javascript.parse(""))]);
    assert.deepEqual(
        result.html,
        expectOk(
            html.parse(`<script type="text/plain">not javascript</script>`),
        ),
    );
}

export function testParseUsesHtmlRawTextRules() {
    const input =
        `<!-- <script>ignored</script> -->` +
        `<script>const value = "<style>not css</style>";</script>` +
        `<style>p::before { content: "<script>"; }</style>`;
    const result = expectOk(parseHtmlDoc(input));

    assert.deepEqual(result.js, [
        expectOk(javascript.parse('const value = "<style>not css</style>";')),
    ]);
    assert.deepEqual(result.css, [
        expectOk(css.parse('p::before { content: "<script>"; }')),
    ]);
    assert.deepEqual(result.html, expectOk(html.parse("")));
}
