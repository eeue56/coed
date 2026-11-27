import { Storage } from "../engine.ts";
import type { Language, Result } from "../types.ts";
import { diff } from "./diff.ts";
import { filterProgram } from "./filter.ts";
import {
    generateProgram,
    generateTypeScriptProgram,
} from "./generate.ts";
import { parse, parseTypeScript } from "./parser/index.ts";
import { checkPurity } from "./purity.ts";
import type { JsNode, Program, Purity } from "./types.ts";
import { viewDiff } from "./viewDiff.ts";

export type JsLanguage = Language<Program, JsNode> & {
    checkPurity: (program: Program) => Purity;
    generateTypeScript: (program: Program) => string;
    parseTypeScript: (input: string, fileName: string) => Result<Program>;
};

/**
 * filters, parser, and generator for working with raw JavaScript, or JavaScript nodes
 *
 * @prop `filter`: filter `JsNode` by the node themselves
 * @prop `generate`: generate JavaScript string from `JsNode`
 * @prop `generateTypeScript`: generate TypeScript string from `JsNode`, including explicit and inferred types
 * @prop `parse`: turn a string into a `JsNode` tree, or string if parsing failed (`Result` type)
 * @prop `diff`: diff two trees
 * @prop `viewDiff`: visualize a diff
 * @prop `storage`: storage engine for the trees (diff aware)
 * @prop `checkPurity`: returns the purity of the program (`Pure`, `ModifiesInputs`, or `HasSideEffects`)
 */
export const javascript: JsLanguage = {
    filter: (filterRules, program) => filterProgram(program, filterRules),
    parse,
    parseTypeScript,
    generate: generateProgram,
    generateTypeScript: generateTypeScriptProgram,
    diff,
    viewDiff,
    storage: () => {
        const storage = Storage<Program>();
        storage.registerDiffer(javascript.diff);
        return storage;
    },
    checkPurity,
};

export * from "./types.ts";
