import { deepStrictEqual } from "assert";
import { css } from "../../../langs/css/index.ts";
import type { CssBlock, CssNode } from "../../../langs/css/types.ts";
import type { FilterResult } from "../../../langs/types.ts";

export function testTagFiltering() {
    const input: CssBlock = {
        kind: "Regular",
        selector: { kind: "Tag", tag: "h1" },
        body: [
            { kind: "Property", name: "border-color", value: "red" },
            { kind: "Property", name: "width", value: "20px" },
            { kind: "Property", name: "padding", value: "1rem" },
            { kind: "Property", name: "height", value: "20vh" },
        ],
    };

    const output: FilterResult<CssBlock[], CssNode> = {
        value: [
            {
                kind: "Regular",
                selector: { kind: "Tag", tag: "h1" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
        errors: [
            {
                context: {
                    kind: "Property",
                    name: "width",
                    value: "20px",
                },
                message: "Filtering out width properties",
            },
        ],
    };

    const actualBlocks: FilterResult<CssBlock[], CssNode> =
        css.filterDeclarations(
            [
                {
                    shouldKeep: (leaf) => {
                        if (leaf.kind === "Property" && leaf.name === "width") {
                            return false;
                        }
                        return true;
                    },
                    reason: "Filtering out width properties",
                },
            ],
            [input],
        );

    deepStrictEqual(actualBlocks, output);
}

export function testMediaFiltering() {
    const input: CssBlock = {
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
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                ],
            },
        ],
    };

    const actualBlocks: FilterResult<CssBlock[], CssNode> =
        css.filterDeclarations(
            [
                {
                    shouldKeep: (leaf) => {
                        if (leaf.kind === "Property") {
                            if (leaf.name !== "width") {
                                return false;
                            }
                        }
                        return true;
                    },
                    reason: "Filtering out non-width properties",
                },
            ],
            [input],
        );

    const output: FilterResult<CssBlock[], CssNode> = {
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
                            { kind: "Property", name: "width", value: "20px" },
                        ],
                    },
                ],
            },
        ],
        errors: [
            {
                context: {
                    kind: "Property",
                    name: "border-color",
                    value: "red",
                },
                message: "Filtering out non-width properties",
            },
            {
                context: {
                    kind: "Property",
                    name: "padding",
                    value: "1rem",
                },
                message: "Filtering out non-width properties",
            },
            {
                context: {
                    kind: "Property",
                    name: "height",
                    value: "20vh",
                },
                message: "Filtering out non-width properties",
            },
        ],
    };

    deepStrictEqual(actualBlocks, output);
}

export function testTagFilteringNested() {
    const input: CssBlock = {
        kind: "Regular",
        selector: { kind: "Tag", tag: "h1" },
        body: [
            { kind: "Property", name: "border-color", value: "red" },
            {
                kind: "Nested",
                declarations: [
                    { kind: "Property", name: "width", value: "20px" },
                ],
                selector: { kind: "Class", class: "nested" },
            },
            { kind: "Property", name: "padding", value: "1rem" },
            { kind: "Property", name: "height", value: "20vh" },
            {
                kind: "Nested",
                declarations: [
                    { kind: "Property", name: "height", value: "30vh" },
                ],
                selector: { kind: "Class", class: "nested" },
            },
        ],
    };

    const output: FilterResult<CssBlock[], CssNode> = {
        value: [
            {
                kind: "Regular",
                selector: { kind: "Tag", tag: "h1" },
                body: [
                    { kind: "Property", name: "border-color", value: "red" },
                    {
                        kind: "Nested",
                        declarations: [],
                        selector: { kind: "Class", class: "nested" },
                    },
                    { kind: "Property", name: "padding", value: "1rem" },
                    { kind: "Property", name: "height", value: "20vh" },
                    {
                        kind: "Nested",
                        declarations: [
                            { kind: "Property", name: "height", value: "30vh" },
                        ],
                        selector: { kind: "Class", class: "nested" },
                    },
                ],
            },
        ],
        errors: [
            {
                context: {
                    kind: "Property",
                    name: "width",
                    value: "20px",
                },
                message: "Filtering out width properties",
            },
        ],
    };

    const actualBlocks: FilterResult<CssBlock[], CssNode> =
        css.filterDeclarations(
            [
                {
                    shouldKeep: (leaf) => {
                        if (leaf.kind === "Property" && leaf.name === "width") {
                            return false;
                        }
                        return true;
                    },
                    reason: "Filtering out width properties",
                },
            ],
            [input],
        );

    deepStrictEqual(actualBlocks, output);
}
