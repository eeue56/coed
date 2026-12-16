import type { Result } from "../types.ts";
import type {
    CssBlock,
    Declaration,
    ExtractedTagsAndClasses,
    Selector,
} from "./types.ts";

type SelectorState =
    "Ready" | "ReadingClass" | "ReadingTag" | "ReadingId" | "ReadingAll";

function selectorStateChange(
    buffer: string[],
    state: SelectorState,
): Selector | null {
    switch (state) {
        case "ReadingClass": {
            return { kind: "Class", class: buffer.join("") };
        }
        case "Ready": {
            return null;
        }
        case "ReadingTag": {
            return { kind: "Tag", tag: buffer.join("") };
        }
        case "ReadingId": {
            return { kind: "Id", id: buffer.join("") };
        }
        case "ReadingAll": {
            return { kind: "All" };
        }
    }
}

export function parseSelector(str: string): Selector {
    str = str.trim();
    const selectors = splitTopLevelSelectors(str);
    if (selectors.length > 1) {
        return {
            kind: "Multiple",
            selectors: selectors.map(parseSelector),
        };
    }

    let state: SelectorState = "Ready";
    let buffer: string[] = [];

    const gatheredSelectors: Selector[] = [];
    let compound: Selector[] = [];

    function currentSelector(): Selector | null {
        const current = selectorStateChange(buffer, state);
        const selectors = current ? [...compound, current] : compound;
        if (selectors.length === 0) return null;
        if (selectors.length === 1) return selectors[0];
        return { kind: "Compound", selectors };
    }

    function startComponent(nextState: SelectorState): void {
        const current = selectorStateChange(buffer, state);
        if (current) compound.push(current);
        buffer = [];
        state = nextState;
    }

    for (let i = 0; i < str.length; i++) {
        const char = str[i];

        switch (char) {
            case "*": {
                state = "ReadingAll";
                break;
            }
            case ".": {
                startComponent("ReadingClass");
                break;
            }
            case "#": {
                startComponent("ReadingId");
                break;
            }
            case ">": {
                const child = parseSelector(str.slice(i + 1, str.length));
                const parent = combineSelectors(
                    gatheredSelectors,
                    currentSelector(),
                );

                if (!parent) {
                    console.error("Error parsing: '", str, "'");
                    return { kind: "All" };
                }
                return { kind: "Child", parent: parent, child: child };
            }
            case ",": {
                const first = currentSelector();
                buffer = [];
                compound = [];

                if (first) {
                    gatheredSelectors.push(first);
                }
                state = "Ready";
                break;
            }
            case "@": {
                return {
                    kind: "Media",
                    query: str.split(" ").slice(1).join(" "),
                };
            }
            case " ":
            case "\t":
            case "\n":
            case "\r": {
                const maybeSelector = currentSelector();
                buffer = [];
                compound = [];
                if (maybeSelector) {
                    gatheredSelectors.push(maybeSelector);
                }
                state = "Ready";
                break;
            }
            case ":": {
                if (str[i + 1] === ":") {
                    const first = currentSelector();
                    const selector = (first
                        ? combineSelectors(gatheredSelectors, first)
                        : combineSelectors(gatheredSelectors, null)) ?? {
                        kind: "All",
                    };
                    return {
                        kind: "PsuedoElement",
                        element: str.slice(i + 2),
                        selector,
                    };
                }

                const closingParenthesis = findPseudoFunctionEnd(str, i);
                if (closingParenthesis !== -1) {
                    const first = currentSelector() ??
                        (str[i - 1] === ")"
                            ? gatheredSelectors.pop()
                            : undefined) ?? { kind: "All" };
                    gatheredSelectors.push({
                        kind: "Psuedo",
                        psuedo: str.slice(i + 1, closingParenthesis + 1),
                        selector: first,
                        ...(state === "ReadingAll" && compound.length === 0
                            ? { explicitUniversal: true }
                            : {}),
                    });
                    buffer = [];
                    compound = [];
                    state = "Ready";
                    i = closingParenthesis;
                    break;
                }

                const first =
                    currentSelector() ??
                    (str[i - 1] === ")"
                        ? combineSelectors(gatheredSelectors, null)
                        : undefined);
                if (!first) {
                    if (gatheredSelectors.length > 0) {
                        return {
                            kind: "Sibling",
                            siblings: [
                                ...gatheredSelectors,
                                {
                                    kind: "Psuedo",
                                    psuedo: str.slice(i + 1),
                                    selector: { kind: "All" },
                                },
                            ],
                        };
                    }
                    return {
                        kind: "Psuedo",
                        psuedo: str.slice(i + 1),
                        selector: { kind: "All" },
                    };
                }
                return {
                    kind: "Psuedo",
                    psuedo: str.slice(i + 1),
                    selector: first,
                    ...(state === "ReadingAll" && compound.length === 0
                        ? { explicitUniversal: true }
                        : {}),
                };
            }
            default: {
                if (state === "Ready") {
                    state = "ReadingTag";
                    buffer.push(char);
                } else {
                    buffer.push(char);
                }
                break;
            }
        }
    }

    const maybeSelector = currentSelector();

    if (maybeSelector) {
        gatheredSelectors.push(maybeSelector);
    }

    if (gatheredSelectors.length === 0) {
        return { kind: "All" };
    } else if (gatheredSelectors.length === 1) {
        return gatheredSelectors[0];
    } else {
        return { kind: "Sibling", siblings: gatheredSelectors };
    }
}

function combineSelectors(
    gathered: Selector[],
    current: Selector | null,
): Selector | null {
    const selectors = current ? [...gathered, current] : gathered;
    if (selectors.length === 0) return null;
    if (selectors.length === 1) return selectors[0];
    return { kind: "Sibling", siblings: selectors };
}

function splitTopLevelSelectors(str: string): string[] {
    const selectors: string[] = [];
    let start = 0;
    let depth = 0;
    let quote = "";
    for (let index = 0; index < str.length; index++) {
        const char = str[index];
        if (quote) {
            if (char === "\\") index++;
            else if (char === quote) quote = "";
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === "\\") {
            index++;
        } else if (char === "(") {
            depth++;
        } else if (char === ")") {
            depth--;
        } else if (char === "," && depth === 0) {
            selectors.push(str.slice(start, index));
            start = index + 1;
        }
    }
    selectors.push(str.slice(start));
    return selectors;
}

function findPseudoFunctionEnd(str: string, colon: number): number {
    const openingParenthesis = str.indexOf("(", colon + 1);
    if (openingParenthesis === -1) return -1;

    let depth = 0;
    let quote = "";
    for (let index = openingParenthesis; index < str.length; index++) {
        const char = str[index];
        if (quote) {
            if (char === "\\") index++;
            else if (char === quote) quote = "";
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === "\\") {
            index++;
        } else if (char === "(") {
            depth++;
        } else if (char === ")" && --depth === 0) {
            return index;
        }
    }
    return -1;
}

export function parseDeclaration(str: string): Declaration {
    const brace = topLevelDelimiter(str, "{");
    if (brace !== -1) {
        const selector = parseSelector(str.slice(0, brace).trim());
        const declarations = parseDeclarations(
            str.slice(brace + 1, str.lastIndexOf("}")),
        );

        return { kind: "Nested", selector, declarations };
    } else {
        const colon = topLevelDelimiter(str, ":");
        return {
            kind: "Property",
            name: (colon === -1 ? str : str.slice(0, colon)).trim(),
            value: colon === -1 ? "" : str.slice(colon + 1).trim(),
        };
    }
}

function topLevelDelimiter(str: string, delimiter: string): number {
    let quote = "";
    let comment = false;
    let depth = 0;
    for (let index = 0; index < str.length; index++) {
        const char = str[index];
        const next = str[index + 1];
        if (comment) {
            if (char === "*" && next === "/") {
                comment = false;
                index++;
            }
        } else if (quote) {
            if (char === "\\") index++;
            else if (char === quote) quote = "";
        } else if (char === "/" && next === "*") {
            comment = true;
            index++;
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === "\\") {
            index++;
        } else if (depth === 0 && char === delimiter) {
            return index;
        } else if (char === "(" || char === "[" || char === "{") {
            depth++;
        } else if (char === ")" || char === "]" || char === "}") {
            depth--;
        }
    }
    return -1;
}

export function parseDeclarations(str: string): Declaration[] {
    const declarations: Declaration[] = [];
    let remaining = str;
    while (remaining.length > 0) {
        const delimiter = topLevelDelimiter(remaining, ";");
        const segment = (
            delimiter === -1 ? remaining : remaining.slice(0, delimiter)
        ).trim();
        if (segment) declarations.push(parseDeclaration(segment));
        if (delimiter === -1) break;
        remaining = remaining.slice(delimiter + 1);
    }
    return declarations;
}

type CssParserState = "ReadingSelector" | "ReadingBody";

function stripLeadingCssComments(value: string): string {
    return value.replace(/^(?:\s|\/\*[\s\S]*?\*\/)*/, "").trim();
}

/** parse css blocks from a string, failing gracefully */
export function parseCssBlocks(css: string): Result<CssBlock[]> {
    let state: CssParserState = "ReadingSelector";
    let buffer: string[] = [];
    let selector: null | string = null;
    let bracketDepth: number = 0;
    const blocks: CssBlock[] = [];

    let quote = "";
    let comment = false;
    for (let index = 0; index < css.length; index++) {
        const char = css[index];
        const next = css[index + 1];
        const hasNext = index + 1 < css.length;
        if (comment) {
            buffer.push(char);
            if (char === "*" && next === "/") {
                buffer.push(next);
                index++;
                comment = false;
            }
            continue;
        }
        if (quote) {
            buffer.push(char);
            if (char === "\\" && hasNext) {
                buffer.push(next);
                index++;
            } else if (char === quote) {
                quote = "";
            }
            continue;
        }
        if (char === "/" && next === "*") {
            buffer.push(char, next);
            index++;
            comment = true;
            continue;
        }
        if (char === '"' || char === "'") {
            quote = char;
            buffer.push(char);
            continue;
        }
        if (char === "\\" && hasNext) {
            buffer.push(char, next);
            index++;
            continue;
        }
        switch (char) {
            case "{": {
                if (state === "ReadingSelector") {
                    bracketDepth = 0;
                    selector = buffer.join("").trim();
                    buffer = [];
                    state = "ReadingBody";
                } else {
                    buffer.push(char);
                    bracketDepth++;
                }
                break;
            }
            case "}": {
                if (bracketDepth === 0) {
                    if (
                        stripLeadingCssComments(selector ?? "") === "@font-face"
                    ) {
                        blocks.push({
                            kind: "FontFace",
                            body: parseDeclarations(buffer.join("").trim()),
                        });
                    } else {
                        const maybeSelector = parseSelector(selector || "");

                        if (maybeSelector.kind === "Media") {
                            const body = parseCssBlocks(buffer.join("").trim());

                            if (body.kind === "Ok") {
                                blocks.push({
                                    kind: "MediaQuery",
                                    selector: maybeSelector,
                                    body: body.value,
                                });
                            }
                        } else {
                            blocks.push({
                                kind: "Regular",
                                selector: maybeSelector,
                                body: parseDeclarations(buffer.join("").trim()),
                            });
                        }
                    }
                    selector = null;
                    buffer = [];
                    state = "ReadingSelector";
                } else {
                    buffer.push(char);
                    bracketDepth--;
                }
                break;
            }
            case ";": {
                if (state === "ReadingSelector") {
                    const statement = stripLeadingCssComments(buffer.join(""));
                    if (/^@import(?:\s|$)/.test(statement)) {
                        blocks.push({
                            kind: "Import",
                            value: statement.slice("@import".length).trim(),
                        });
                    }
                    buffer = [];
                } else {
                    buffer.push(char);
                }
                break;
            }
            default: {
                buffer.push(char);
                break;
            }
        }
    }

    return { kind: "Ok", value: blocks };
}

/**
 * get the tags and classes referenced in a seletor tree
 */
export function selectorToTagsAndClasses(
    selector: Selector,
): ExtractedTagsAndClasses {
    switch (selector.kind) {
        case "Class": {
            return { tags: [], classes: [selector.class] };
        }
        case "Tag": {
            return {
                tags: [selector.tag],
                classes: [],
            };
        }
        case "Child": {
            const parent = selectorToTagsAndClasses(selector.parent);
            const child = selectorToTagsAndClasses(selector.child);

            return {
                tags: [...parent.tags, ...child.tags],
                classes: [...parent.classes, ...child.classes],
            };
        }
        case "Id": {
            return { tags: [], classes: [] };
        }
        case "Sibling": {
            const result: ExtractedTagsAndClasses = {
                tags: [],
                classes: [],
            };
            for (const sibling of selector.siblings) {
                const { tags, classes } = selectorToTagsAndClasses(sibling);
                result.tags = [...result.tags, ...tags];
                result.classes = [...result.classes, ...classes];
            }

            return result;
        }
        case "Psuedo": {
            return selectorToTagsAndClasses(selector.selector);
        }
        case "PsuedoElement": {
            return selectorToTagsAndClasses(selector.selector);
        }
        case "Multiple":
        case "Compound": {
            const result: ExtractedTagsAndClasses = {
                tags: [],
                classes: [],
            };
            for (const sibling of selector.selectors) {
                const { tags, classes } = selectorToTagsAndClasses(sibling);
                result.tags = [...result.tags, ...tags];
                result.classes = [...result.classes, ...classes];
            }

            return result;
        }
        case "All": {
            return { tags: [], classes: [] };
        }
        case "Media": {
            return { tags: [], classes: [] };
        }
    }
}

/**
 * extract the tags and classes from a css block
 */
function cssBlockToTagsAndClasses(block: CssBlock): ExtractedTagsAndClasses {
    switch (block.kind) {
        case "Regular": {
            return selectorToTagsAndClasses(block.selector);
        }
        case "Import":
        case "FontFace": {
            return { tags: [], classes: [] };
        }
        case "MediaQuery": {
            const result: ExtractedTagsAndClasses = {
                tags: [],
                classes: [],
            };
            for (const child of block.body) {
                const { tags, classes } = cssBlockToTagsAndClasses(child);
                result.tags = [...result.tags, ...tags];
                result.classes = [...result.classes, ...classes];
            }

            return result;
        }
    }
}

export function cssBlocksToTagsAndClasses(
    blocks: CssBlock[],
): ExtractedTagsAndClasses {
    const result: ExtractedTagsAndClasses = {
        tags: [],
        classes: [],
    };
    for (const block of blocks) {
        const { tags, classes } = cssBlockToTagsAndClasses(block);
        result.tags = [...result.tags, ...tags];
        result.classes = [...result.classes, ...classes];
    }

    return result;
}
