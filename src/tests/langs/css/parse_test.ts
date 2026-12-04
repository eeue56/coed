import { deepStrictEqual } from "assert";
import { css } from "../../../langs/css/index.ts";
import type { CssBlock } from "../../../langs/css/types.ts";
import type { Result } from "../../../langs/types.ts";

export function testDeclarationsPreserveSemicolonsInStringsAndFunctions() {
    const source = `.widget { background: url("data:image/png;base64,AAAA"); content: "a;{b}"; }`;
    const parsed = css.parse(source);
    if (parsed.kind === "Err") throw new Error(parsed.error);
    deepStrictEqual(
        parsed.value[0]?.kind === "Regular" && parsed.value[0].body,
        [
            {
                kind: "Property",
                name: "background",
                value: 'url("data:image/png;base64,AAAA")',
            },
            { kind: "Property", name: "content", value: '"a;{b}"' },
        ],
    );
}

export function testTagParsing() {
    const input = `
h1 {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: { kind: "Tag", tag: "h1" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks: Result<CssBlock[]> = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testClassParsing() {
    const input = `
.hello {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: { kind: "Class", class: "hello" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testIdParsing() {
    const input = `
#hello {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: { kind: "Id", id: "hello" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testAllParsing() {
    const input = `
* {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: { kind: "All" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testChildParsing() {
    const input = `
h1 > .hello > #world {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: {
                    kind: "Child",
                    parent: { kind: "Tag", tag: "h1" },
                    child: {
                        kind: "Child",
                        parent: { kind: "Class", class: "hello" },
                        child: { kind: "Id", id: "world" },
                    },
                },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testSiblingParsing() {
    const input = `
h1 .hello #world {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: {
                    kind: "Sibling",
                    siblings: [
                        { kind: "Tag", tag: "h1" },
                        { kind: "Class", class: "hello" },
                        { kind: "Id", id: "world" },
                    ],
                },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testStandaloneRootPseudoParsing() {
    const input = ` :root {
    --surface: white;
}`;
    const parsed = css.parse(input);
    if (parsed.kind === "Err") throw new Error(parsed.error);

    deepStrictEqual(parsed.value[0], {
        kind: "Regular",
        selector: {
            kind: "Psuedo",
            psuedo: "root",
            selector: { kind: "All" },
        },
        body: [{ kind: "Property", name: "--surface", value: "white" }],
    });
    deepStrictEqual(
        css.generate(parsed.value),
        `:root {
    --surface: white;
}`,
    );
}

export function testPsuedoParsing() {
    const input = `
h1:hover {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: {
                    kind: "Psuedo",
                    psuedo: "hover",
                    selector: { kind: "Tag", tag: "h1" },
                },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testPsuedoElementParsing() {
    const input = `
h1::before {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: {
                    kind: "PsuedoElement",
                    element: "before",
                    selector: { kind: "Tag", tag: "h1" },
                },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testFunctionalPseudoElementParsing() {
    const input = `.dd-app :is(details>summary)::marker { content: "x"; }`;
    const parsed = css.parse(input);
    if (parsed.kind === "Err") throw new Error(parsed.error);

    deepStrictEqual(parsed.value[0], {
        kind: "Regular",
        selector: {
            kind: "PsuedoElement",
            element: "marker",
            selector: {
                kind: "Sibling",
                siblings: [
                    { kind: "Class", class: "dd-app" },
                    {
                        kind: "Psuedo",
                        psuedo: "is(details>summary)",
                        selector: { kind: "All" },
                    },
                ],
            },
        },
        body: [{ kind: "Property", name: "content", value: '"x"' }],
    });
    deepStrictEqual(
        css.generate(parsed.value),
        input.replace(` { content: "x"; }`, ` {\n    content: "x";\n}`),
    );
}

export function testLegacyPseudoAfterFunctionalPseudo() {
    const input = `.dd-app :is(details>summary):after {
    content: "x";
}`;
    const parsed = css.parse(input);
    if (parsed.kind === "Err") throw new Error(parsed.error);

    deepStrictEqual(parsed.value[0], {
        kind: "Regular",
        selector: {
            kind: "Psuedo",
            psuedo: "after",
            selector: {
                kind: "Sibling",
                siblings: [
                    { kind: "Class", class: "dd-app" },
                    {
                        kind: "Psuedo",
                        psuedo: "is(details>summary)",
                        selector: { kind: "All" },
                    },
                ],
            },
        },
        body: [{ kind: "Property", name: "content", value: '"x"' }],
    });
    deepStrictEqual(css.generate(parsed.value), input);
}

export function testChainedFunctionalPseudos() {
    const input = `.dd-app :is(details>summary):not(.hidden):after {
    content: "x";
}`;
    const parsed = css.parse(input);
    if (parsed.kind === "Err") throw new Error(parsed.error);
    deepStrictEqual(css.generate(parsed.value), input);
}

export function testMultipleParsing() {
    const input = `
.hello, h1:hover, #world > div {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: {
                    kind: "Multiple",
                    selectors: [
                        { kind: "Class", class: "hello" },
                        {
                            kind: "Psuedo",
                            psuedo: "hover",
                            selector: { kind: "Tag", tag: "h1" },
                        },
                        {
                            kind: "Child",
                            parent: { kind: "Id", id: "world" },
                            child: { kind: "Tag", tag: "div" },
                        },
                    ],
                },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testMediaParsing() {
    const input = `

@media (min-width: 1100px) {
    .hello, h1:hover, #world > div {
        border-color: red;
        width: 20px;
        padding: 1rem;
        height: 20vh;
    }
}
    `.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "MediaQuery",
                selector: {
                    kind: "Media",
                    query: "(min-width: 1100px)",
                },
                body: [
                    {
                        kind: "Regular",
                        selector: {
                            kind: "Multiple",
                            selectors: [
                                { kind: "Class", class: "hello" },
                                {
                                    kind: "Psuedo",
                                    psuedo: "hover",
                                    selector: { kind: "Tag", tag: "h1" },
                                },
                                {
                                    kind: "Child",
                                    parent: { kind: "Id", id: "world" },
                                    child: { kind: "Tag", tag: "div" },
                                },
                            ],
                        },
                        body: [
                            {
                                kind: "Property",
                                name: "border-color",
                                value: "red",
                            },
                            { kind: "Property", name: "width", value: "20px" },
                            {
                                kind: "Property",
                                name: "padding",
                                value: "1rem",
                            },
                            { kind: "Property", name: "height", value: "20vh" },
                        ],
                    },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}

export function testEntireFileParsing() {
    const input = `
h1 {
    border-color: red;
    width: 20px;
    padding: 1rem;
    height: 20vh;
}

.title {
    border-color: red;
    width: 20px;
    padding: 2rem;
}

#hello {
    border-color: blue;
}

@media (min-width: 1100px) {
    .hello, h1:hover, #world > div {
        border-color: red;
        width: 20px;
        padding: 1rem;
        height: 20vh;
    }
}
`.trim();

    const output: Result<CssBlock[]> = {
        kind: "Ok",
        value: [
            {
                kind: "Regular",
                selector: { kind: "Tag", tag: "h1" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
            {
                kind: "Regular",
                selector: { kind: "Class", class: "title" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "width", value: "20px" },
                    { kind: "Property", name: "padding", value: "2rem" },
                ],
            },
            {
                kind: "Regular",
                selector: { kind: "Id", id: "hello" },
                body: [
                    { kind: "Property", name: "border-color", value: "blue" },
                ],
            },
            {
                kind: "MediaQuery",
                selector: {
                    kind: "Media",
                    query: "(min-width: 1100px)",
                },
                body: [
                    {
                        kind: "Regular",
                        selector: {
                            kind: "Multiple",
                            selectors: [
                                { kind: "Class", class: "hello" },
                                {
                                    kind: "Psuedo",
                                    psuedo: "hover",
                                    selector: { kind: "Tag", tag: "h1" },
                                },
                                {
                                    kind: "Child",
                                    parent: { kind: "Id", id: "world" },
                                    child: { kind: "Tag", tag: "div" },
                                },
                            ],
                        },
                        body: [
                            {
                                kind: "Property",
                                name: "border-color",
                                value: "red",
                            },
                            { kind: "Property", name: "width", value: "20px" },
                            {
                                kind: "Property",
                                name: "padding",
                                value: "1rem",
                            },
                            { kind: "Property", name: "height", value: "20vh" },
                        ],
                    },
                ],
            },
        ],
    };

    const actualBlocks = css.parse(input);

    deepStrictEqual(actualBlocks, output);
    deepStrictEqual(css.generate(actualBlocks.value), input);
}
