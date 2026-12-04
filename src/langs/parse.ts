import { createDOMParser } from "#dom_parser";
import type { HtmlNode } from "../coed.ts";
import { parseCssBlocks } from "./css/parse.ts";
import type { CssBlock } from "./css/types.ts";
import { parseDocument } from "./html/parse.ts";
import { parse as parseJavaScript } from "./javascript/parser/index.ts";
import type { Program } from "./javascript/types.ts";
import type { Result } from "./types.ts";

/**
 * A program from a html document, with css/js pulled out from inline script or style tags
 */
export type HtmlDoc = {
    css: CssBlock[][];
    js: Program[];
    html: HtmlNode<unknown>;
};

const javascriptTypes = new Set([
    "application/ecmascript",
    "application/javascript",
    "application/x-ecmascript",
    "application/x-javascript",
    "text/ecmascript",
    "text/javascript",
    "text/javascript1.0",
    "text/javascript1.1",
    "text/javascript1.2",
    "text/javascript1.3",
    "text/javascript1.4",
    "text/javascript1.5",
    "text/jscript",
    "text/livescript",
    "text/x-ecmascript",
    "text/x-javascript",
]);

/** parse a html document and extract inline CSS and JavaScript */
export function parseHtmlDoc(input: string): Result<HtmlDoc> {
    const document = createDOMParser().parseFromString(input, "text/html");
    const css: CssBlock[][] = [];
    const js: Program[] = [];

    const errors: string[] = [];

    for (const element of document.querySelectorAll("style, script")) {
        const type = (element.getAttribute("type") ?? "").trim().toLowerCase();
        if (element.localName === "style") {
            if (type !== "" && type !== "text/css") continue;
            const parsed = parseCssBlocks(element.textContent);

            if (parsed.kind === "Ok") {
                css.push(parsed.value);
            } else {
                errors.push(parsed.error);
            }
        } else {
            const hasSrc = element.hasAttribute("src");
            const isModule = type === "module";
            const isEmptyType = type === "";
            const isNotJavaScript =
                !isEmptyType && !isModule && !javascriptTypes.has(type);

            if (hasSrc || isNotJavaScript) {
                continue;
            }

            const parsed = parseJavaScript(element.textContent);
            if (parsed.kind === "Ok") {
                js.push(parsed.value);
            } else {
                errors.push(parsed.error);
            }
        }
        element.remove();
    }

    const html = parseDocument(document);

    if (html.kind === "Err") {
        errors.push(html.error);
    }

    if (errors.length > 0 || html.kind === "Err") {
        return { kind: "Err", error: errors.join("\n") };
    }
    return { kind: "Ok", value: { css, js, html: html.value } };
}
