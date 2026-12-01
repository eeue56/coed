/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */
import { deepStrictEqual } from "assert";
import * as fs from "fs";
import { join } from "path";
import type { HtmlNode } from "../../../../coed.ts";
import * as coed from "../../../../coed.ts";
import { css } from "../../../../langs/css/index.ts";
import { html } from "../../../../langs/html/index.ts";
import { javascript } from "../../../../langs/javascript/index.ts";
import type { JsNode, Program } from "../../../../langs/javascript/types.ts";
import type { Result } from "../../../../langs/types.ts";

const rootPath = "src/tests/langs/real_examples/dinosaur_quiz";

const htmlString = fs.readFileSync(
    join(process.cwd(), rootPath, "web/index.html"),
    "utf-8",
);
const cssString = fs.readFileSync(
    join(process.cwd(), rootPath, "web/style.css"),
    "utf-8",
);
const jsString = fs.readFileSync(
    join(process.cwd(), rootPath, "web/script.js"),
    "utf-8",
);

export function testParseHtml() {
    const parsedHtml = html.parse(htmlString);

    deepStrictEqual(parsedHtml.kind, "Ok");

    deepStrictEqual(
        parsedHtml.value,
        coed.html(
            [],
            [],
            [
                coed.head([], [], []),
                coed.body(
                    [],
                    [],
                    [
                        coed.h1([], [], [coed.text("Dinosaur Quiz")]),
                        coed.text("\n"),
                        coed.div([], [coed.attribute("id", "quiz")], []),
                        coed.text("\n"),
                        coed.button(
                            [],
                            [coed.attribute("onclick", "check()")],
                            [coed.text("Submit")],
                        ),
                        coed.text("\n"),
                        coed.p([], [coed.attribute("id", "result")], []),
                        coed.text("\n\n"),
                        coed.link(
                            [],
                            [
                                coed.attribute("rel", "stylesheet"),
                                coed.attribute("href", "style.css"),
                            ],
                        ),
                        coed.text("\n"),
                        coed.script(
                            [],
                            [coed.attribute("src", "script.js")],
                            [],
                        ),
                        coed.text("\n"),
                    ],
                ),
            ],
        ),
    );

    deepStrictEqual(
        html.filter(
            [
                {
                    shouldKeep: (node: HtmlNode<unknown>) => {
                        if (
                            node.kind === "text" &&
                            (node.text === "\n" || node.text === "\n\n")
                        ) {
                            return false;
                        }
                        return true;
                    },
                    reason: "Remove pointless newlines",
                },
            ],
            parsedHtml.value,
        ).value,
        coed.html(
            [],
            [],
            [
                coed.head([], [], []),
                coed.body(
                    [],
                    [],
                    [
                        coed.h1([], [], [coed.text("Dinosaur Quiz")]),
                        coed.text(""),
                        coed.div([], [coed.attribute("id", "quiz")], []),
                        coed.text(""),
                        coed.button(
                            [],
                            [coed.attribute("onclick", "check()")],
                            [coed.text("Submit")],
                        ),
                        coed.text(""),
                        coed.p([], [coed.attribute("id", "result")], []),
                        coed.text(""),
                        coed.link(
                            [],
                            [
                                coed.attribute("rel", "stylesheet"),
                                coed.attribute("href", "style.css"),
                            ],
                        ),
                        coed.text(""),
                        coed.script(
                            [],
                            [coed.attribute("src", "script.js")],
                            [],
                        ),
                        coed.text(""),
                    ],
                ),
            ],
        ),
    );

    deepStrictEqual(
        html.generate(parsedHtml.value).replaceAll(/\s+/g, ""),
        `<html><head></head><body>${htmlString}</body></html>`
            .replace(
                `<link rel="stylesheet" href="style.css" />`,
                `<link rel="stylesheet" href="style.css">`,
            )
            .replaceAll(/\s+/g, ""),
    );
}

export function testParseCss() {
    const parsedCss = css.parse(cssString);

    deepStrictEqual(parsedCss.kind, "Ok");

    deepStrictEqual(parsedCss.value, [
        {
            kind: "Regular",
            selector: {
                kind: "Tag",
                tag: "body",
            },
            body: [
                {
                    kind: "Property",
                    name: "font",
                    value: "16px Arial",
                },
                {
                    kind: "Property",
                    name: "max-width",
                    value: "500px",
                },
                {
                    kind: "Property",
                    name: "margin",
                    value: "40px auto",
                },
            ],
        },
        {
            kind: "Regular",
            selector: {
                kind: "Tag",
                tag: "label",
            },
            body: [
                {
                    kind: "Property",
                    name: "display",
                    value: "block",
                },
                {
                    kind: "Property",
                    name: "margin",
                    value: "8px",
                },
            ],
        },
    ]);

    deepStrictEqual(css.generate(parsedCss.value), cssString.trim());
}

export function testParseJs() {
    const parsedJs = javascript.parse(jsString);

    deepStrictEqual(parsedJs, {
        kind: "Ok",
        value: [
            {
                kind: "ConstStatement",
                jsDoc: [],
                name: "questions",
                value: {
                    kind: "ArrayExpression",
                    elements: [
                        {
                            kind: "ObjectExpression",
                            properties: {
                                q: {
                                    kind: "StringExpression",
                                    value: "Which dinosaur was a herbivore?",
                                },
                                options: {
                                    kind: "ArrayExpression",
                                    elements: [
                                        {
                                            kind: "StringExpression",
                                            value: "T. rex",
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "Triceratops",
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "Velociraptor",
                                        },
                                    ],
                                },
                                answer: {
                                    kind: "StringExpression",
                                    value: "Triceratops",
                                },
                            },
                        },
                        {
                            kind: "ObjectExpression",
                            properties: {
                                q: {
                                    kind: "StringExpression",
                                    value: "Which dinosaur had a long neck?",
                                },
                                options: {
                                    kind: "ArrayExpression",
                                    elements: [
                                        {
                                            kind: "StringExpression",
                                            value: "Brachiosaurus",
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "Stegosaurus",
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "Spinosaurus",
                                        },
                                    ],
                                },
                                answer: {
                                    kind: "StringExpression",
                                    value: "Brachiosaurus",
                                },
                            },
                        },
                    ],
                },
            },
            {
                kind: "AssignmentExpression",
                target: {
                    kind: "ObjectPropertyExpression",
                    object: {
                        kind: "NameLookupExpression",
                        name: "quiz",
                    },
                    property: {
                        kind: "NameLookupExpression",
                        name: "innerHTML",
                    },
                },
                value: {
                    kind: "ObjectMethodCallExpression",
                    object: {
                        kind: "ObjectMethodCallExpression",
                        object: {
                            kind: "NameLookupExpression",
                            name: "questions",
                        },
                        method: {
                            kind: "NameLookupExpression",
                            name: "map",
                        },
                        arguments: [
                            {
                                kind: "ArrowFunctionExpression",
                                isAsync: false,
                                parameters: ["x", "i"],
                                body: {
                                    kind: "StringLiteralExpression",
                                    values: [
                                        {
                                            kind: "StringExpression",
                                            value: "\n  <p>",
                                        },
                                        {
                                            kind: "ObjectPropertyExpression",
                                            object: {
                                                kind: "NameLookupExpression",
                                                name: "x",
                                            },
                                            property: {
                                                kind: "NameLookupExpression",
                                                name: "q",
                                            },
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "</p>\n  ",
                                        },
                                        {
                                            kind: "ObjectMethodCallExpression",
                                            object: {
                                                kind: "ObjectMethodCallExpression",
                                                object: {
                                                    kind: "ObjectPropertyExpression",
                                                    object: {
                                                        kind: "NameLookupExpression",
                                                        name: "x",
                                                    },
                                                    property: {
                                                        kind: "NameLookupExpression",
                                                        name: "options",
                                                    },
                                                },
                                                method: {
                                                    kind: "NameLookupExpression",
                                                    name: "map",
                                                },
                                                arguments: [
                                                    {
                                                        kind: "ArrowFunctionExpression",
                                                        isAsync: false,
                                                        parameters: ["o"],
                                                        body: {
                                                            kind: "StringLiteralExpression",
                                                            values: [
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: '\n    <label><input type="radio" name="q',
                                                                },
                                                                {
                                                                    kind: "NameLookupExpression",
                                                                    name: "i",
                                                                },
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: '" value="',
                                                                },
                                                                {
                                                                    kind: "NameLookupExpression",
                                                                    name: "o",
                                                                },
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: '"> ',
                                                                },
                                                                {
                                                                    kind: "NameLookupExpression",
                                                                    name: "o",
                                                                },
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: "</label>\n  ",
                                                                },
                                                            ],
                                                        },
                                                    },
                                                ],
                                            },
                                            method: {
                                                kind: "NameLookupExpression",
                                                name: "join",
                                            },
                                            arguments: [
                                                {
                                                    kind: "StringExpression",
                                                    value: "",
                                                },
                                            ],
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: "\n",
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                    method: {
                        kind: "NameLookupExpression",
                        name: "join",
                    },
                    arguments: [
                        {
                            kind: "StringExpression",
                            value: "",
                        },
                    ],
                },
            },
            {
                kind: "FunctionDeclaration",
                jsDoc: [],
                name: "check",
                isAsync: false,
                parameters: [],
                body: [
                    {
                        kind: "LetStatement",
                        jsDoc: [],
                        name: "score",
                        value: {
                            kind: "NumberExpression",
                            value: 0,
                        },
                    },
                    {
                        kind: "LineTerminatedExpression",
                        expressions: [
                            {
                                kind: "ObjectMethodCallExpression",
                                object: {
                                    kind: "NameLookupExpression",
                                    name: "questions",
                                },
                                method: {
                                    kind: "NameLookupExpression",
                                    name: "forEach",
                                },
                                arguments: [
                                    {
                                        kind: "ArrowFunctionExpression",
                                        parameters: ["x", "i"],
                                        isAsync: false,
                                        body: [
                                            {
                                                kind: "ConstStatement",
                                                jsDoc: [],
                                                name: "selected",
                                                value: {
                                                    kind: "ObjectMethodCallExpression",
                                                    object: {
                                                        kind: "NameLookupExpression",
                                                        name: "document",
                                                    },
                                                    method: {
                                                        kind: "NameLookupExpression",
                                                        name: "querySelector",
                                                    },
                                                    arguments: [
                                                        {
                                                            kind: "StringLiteralExpression",
                                                            values: [
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: 'input[name="q',
                                                                },
                                                                {
                                                                    kind: "NameLookupExpression",
                                                                    name: "i",
                                                                },
                                                                {
                                                                    kind: "StringExpression",
                                                                    value: '"]:checked',
                                                                },
                                                            ],
                                                        },
                                                    ],
                                                },
                                            },
                                            {
                                                kind: "IfStatement",
                                                condition: {
                                                    kind: "EqualityExpression",
                                                    left: {
                                                        kind: "ObjectPropertyExpression",
                                                        object: {
                                                            kind: "NameLookupExpression",
                                                            name: "selected",
                                                        },
                                                        property: {
                                                            kind: "NameLookupExpression",
                                                            name: "value",
                                                        },
                                                        optional: true,
                                                    },
                                                    right: {
                                                        kind: "ObjectPropertyExpression",
                                                        object: {
                                                            kind: "NameLookupExpression",
                                                            name: "x",
                                                        },
                                                        property: {
                                                            kind: "NameLookupExpression",
                                                            name: "answer",
                                                        },
                                                    },
                                                },
                                                thenBranch: [
                                                    {
                                                        kind: "LineTerminatedExpression",
                                                        expressions: [
                                                            {
                                                                kind: "IncrementExpression",
                                                                variable:
                                                                    "score",
                                                            },
                                                        ],
                                                    },
                                                ],
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        kind: "LineTerminatedExpression",
                        expressions: [
                            {
                                kind: "AssignmentExpression",
                                target: {
                                    kind: "ObjectPropertyExpression",
                                    object: {
                                        kind: "NameLookupExpression",
                                        name: "result",
                                    },
                                    property: {
                                        kind: "NameLookupExpression",
                                        name: "textContent",
                                    },
                                },
                                value: {
                                    kind: "StringLiteralExpression",
                                    values: [
                                        {
                                            kind: "StringExpression",
                                            value: "",
                                        },
                                        {
                                            kind: "NameLookupExpression",
                                            name: "score",
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: " / ",
                                        },
                                        {
                                            kind: "ObjectPropertyExpression",
                                            object: {
                                                kind: "NameLookupExpression",
                                                name: "questions",
                                            },
                                            property: {
                                                kind: "NameLookupExpression",
                                                name: "length",
                                            },
                                        },
                                        {
                                            kind: "StringExpression",
                                            value: " correct",
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                ],
            },
        ],
    } as Result<Program>);

    deepStrictEqual(parsedJs.kind, "Ok");

    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node: JsNode) => {
                    if (node.kind === "NameLookupExpression") {
                        if (node.name.length === 1) {
                            return false;
                        }
                    }

                    if (node.kind === "ObjectPropertyExpression") {
                        if (
                            node.property.kind === "NameLookupExpression" &&
                            node.property.name.length === 1
                        ) {
                            return false;
                        }
                    }

                    if (node.kind === "ObjectExpression") {
                        if (
                            Object.keys(node.properties).some(
                                (key) => key.length === 1,
                            )
                        ) {
                            return false;
                        }
                    }

                    if (node.kind === "ArrowFunctionExpression") {
                        if (
                            node.parameters.some((param) => param.length === 1)
                        ) {
                            return false;
                        }
                    }

                    return true;
                },
                reason: "No one letter variable or property names unless it is an index",
            },
        ],
        parsedJs.value,
    );

    deepStrictEqual(
        filtered.errors.map((error) => error.message),
        [
            "No one letter variable or property names unless it is an index",
            "No one letter variable or property names unless it is an index",
            "No one letter variable or property names unless it is an index",
            "No one letter variable or property names unless it is an index",
        ],
    );

    deepStrictEqual(filtered.value, [
        {
            kind: "ConstStatement",
            jsDoc: [],
            name: "questions",
            value: {
                kind: "ArrayExpression",
                elements: [],
            },
        },
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "check",
            isAsync: false,
            parameters: [],
            body: [
                {
                    kind: "LetStatement",
                    jsDoc: [],
                    name: "score",
                    value: {
                        kind: "NumberExpression",
                        value: 0,
                    },
                },
                {
                    kind: "LineTerminatedExpression",
                    expressions: [],
                },
                {
                    kind: "LineTerminatedExpression",
                    expressions: [
                        {
                            kind: "AssignmentExpression",
                            target: {
                                kind: "ObjectPropertyExpression",
                                object: {
                                    kind: "NameLookupExpression",
                                    name: "result",
                                },
                                property: {
                                    kind: "NameLookupExpression",
                                    name: "textContent",
                                },
                            },
                            value: {
                                kind: "StringLiteralExpression",
                                values: [
                                    {
                                        kind: "StringExpression",
                                        value: "",
                                    },
                                    {
                                        kind: "NameLookupExpression",
                                        name: "score",
                                    },
                                    { kind: "StringExpression", value: " / " },
                                    {
                                        kind: "ObjectPropertyExpression",
                                        object: {
                                            kind: "NameLookupExpression",
                                            name: "questions",
                                        },
                                        property: {
                                            kind: "NameLookupExpression",
                                            name: "length",
                                        },
                                    },
                                    {
                                        kind: "StringExpression",
                                        value: " correct",
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        },
    ] as Program);

    const generated = javascript.generate(parsedJs.value);

    deepStrictEqual(
        generated.startsWith(
            `const questions = [\n    {\n        "q": "Which dinosaur was a herbivore?",`,
        ),
        true,
    );
    deepStrictEqual(generated.includes(`"answer": "Triceratops"`), true);
    deepStrictEqual(generated.includes(`"answer": "Brachiosaurus"`), true);
    deepStrictEqual(
        generated.includes(`quiz.innerHTML = questions.map((x, i) => \``),
        true,
    );
    deepStrictEqual(
        generated.includes(
            "result.textContent = `${score} / ${questions.length} correct`;",
        ),
        true,
    );
}
