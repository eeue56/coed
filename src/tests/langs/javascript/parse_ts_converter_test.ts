/** Tests the compiler-backed JavaScript and TypeScript parser. */
import * as assert from "assert";
import { runInNewContext } from "node:vm";
import {
    generateProgram,
    generateTypeScriptProgram,
} from "../../../langs/javascript/generate.ts";
import { javascript } from "../../../langs/javascript/index.ts";
import {
    parse,
    parseExpression,
} from "../../../langs/javascript/parser/tsConverter.ts";
import type { Result } from "../../../langs/types.ts";

function expectOk<T>(result: Result<T>): T {
    if (result.kind !== "Ok") {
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

export function testSparseArraysRoundTrip() {
    const sources = [
        "[]",
        "[,]",
        "[,,]",
        "[1, , 2]",
        "[1,,]",
        "[, 1,]",
        "[[1],,]",
        "[, [,,], { value: 1 },,]",
        "[...[,],,]",
    ];
    for (const source of sources) {
        const program = expectOk(parse(`const value = ${source};`));
        const generated = generateProgram(program);
        const generatedTypeScript = generateTypeScriptProgram(program);
        const describe = (code: string): unknown => {
            const result: unknown = runInNewContext(
                `${code}
                function describe(item) {
                    if (!Array.isArray(item)) return item;
                    return { length: item.length, entries: Object.keys(item).map(key => [key, describe(item[key])]) };
                }
                JSON.stringify(describe(value));`,
            );
            return result;
        };
        assert.strictEqual(
            describe(generated),
            describe(`const value = ${source};`),
            source,
        );
        assert.strictEqual(
            describe(generatedTypeScript),
            describe(generated),
            source,
        );
        assert.deepStrictEqual(expectOk(parse(generated)), program, source);
        assert.deepStrictEqual(
            expectOk(parse(generatedTypeScript)),
            program,
            source,
        );
    }

    const expression = expectOk(parseExpression("[, 1,,]"));
    assert.deepStrictEqual(expression, {
        kind: "ArrayExpression",
        elements: [
            { kind: "ArrayHole" },
            { kind: "NumberExpression", value: 1 },
            { kind: "ArrayHole" },
        ],
    });
}

export function testSparseArrayAssignmentAndTypedInitializer() {
    const source = `
        let first = 0, last = 0;
        [first,, last] = [1, 2, 3];
        first + last;
    `;
    const program = expectOk(parse(source));
    const generated = generateProgram(program);
    assert.strictEqual(runInNewContext(generated), runInNewContext(source));
    assert.deepStrictEqual(expectOk(parse(generated)), program);

    const typed = expectOk(
        javascript.parseTypeScript(
            "const values: number[] = [1,, 3,,];",
            "sparse.ts",
        ),
    );
    const generatedTypeScript = generateTypeScriptProgram(typed);
    assert.match(generatedTypeScript, /: number\[\]/);
    assert.deepStrictEqual(
        expectOk(javascript.parseTypeScript(generatedTypeScript, "sparse.ts")),
        typed,
    );
    const generatedJavaScript = generateProgram(typed);
    assert.strictEqual(
        runInNewContext(
            `${generatedJavaScript}\nJSON.stringify([values.length, Object.keys(values)]);`,
        ),
        JSON.stringify([4, ["0", "2"]]),
    );
}

export function testSparseArraysAreFilteredAndInspected() {
    const program = expectOk(parse("const values = [, effect(),, 2,,];"));
    assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
    const unchanged = javascript.filter([], program);
    assert.deepStrictEqual(unchanged.value, program);
    assert.deepStrictEqual(unchanged.errors, []);

    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) => node.kind !== "FunctionCallExpression",
                reason: "No calls",
            },
        ],
        program,
    );
    assert.strictEqual(filtered.errors.length, 1);
    assert.strictEqual(javascript.checkPurity(filtered.value), "Pure");
    const generated = generateProgram(filtered.value);
    assert.strictEqual(
        runInNewContext(
            `${generated}\nJSON.stringify([values.length, Object.keys(values)]);`,
        ),
        JSON.stringify([4, ["2"]]),
    );
    assert.deepStrictEqual(expectOk(parse(generated)), filtered.value);
}

export function testStandaloneBlocksPreserveScopeAndControlFlow() {
    const source = `
        let value = 1;
        let total = 0;
        {
            let value = 10;
            { let value = 100; total += value; }
            {}
            for (let i = 0; i < 3; i++) {
                { if (i === 0) continue; if (i === 2) break; total += value; }
            }
        }
        total + value;
    `;
    const program = expectOk(parse(source));
    assert.strictEqual(program[2].kind, "BlockStatement");
    const generated = generateProgram(program);
    assert.strictEqual(runInNewContext(generated), runInNewContext(source));
    assert.strictEqual(runInNewContext(generated), 111);
    expectOk(parse(generated));

    const typed = expectOk(parse("{ const value: number = 1; { value; } }"));
    const generatedTypeScript = generateTypeScriptProgram(typed);
    assert.match(generatedTypeScript, /const value: number = 1/);
    expectOk(parse(generatedTypeScript));
    assert.doesNotMatch(generateProgram(typed), /: number/);
}

export function testLabeledStatementsPreserveControlFlow() {
    const source = `
        let total = 0;
        outer: for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) {
                if (j === 1) continue outer;
                total++;
            }
        }
        done: {
            total += 10;
            break done;
            total += 100;
        }
        scope: { const scoped = 2; }
        switchLabel: {
            switch (1) {
                case 1: break switchLabel;
                default: total += 1000;
            }
            total += 1000;
        }
        total;
    `;
    const program = expectOk(parse(source));
    assert.strictEqual(program[1].kind, "LabeledStatement");
    assert.strictEqual(program[3].kind, "LabeledStatement");
    if (program[3].kind === "LabeledStatement") {
        assert.strictEqual(program[3].body[0].kind, "BlockStatement");
    }
    assert.strictEqual(program[4].kind, "LabeledStatement");
    const generated = generateProgram(program);
    assert.strictEqual(runInNewContext(generated), runInNewContext(source));
    assert.strictEqual(runInNewContext(generated), 13);
    expectOk(parse(generated));
}

export function testStandaloneBlocksAreFilteredAndInspectedRecursively() {
    const program = expectOk(parse("{ { effect(); } }"));
    assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
    const unchanged = javascript.filter([], program);
    assert.deepStrictEqual(unchanged.value, program);
    assert.deepStrictEqual(unchanged.errors, []);

    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) => node.kind !== "FunctionCallExpression",
                reason: "No calls",
            },
        ],
        program,
    );
    assert.strictEqual(filtered.errors.length, 1);
    assert.strictEqual(filtered.errors[0].message, "No calls");
    assert.doesNotMatch(generateProgram(filtered.value), /effect/);
    assert.match(generateProgram(filtered.value), /\{/);
}

export async function testNetworkInterceptorPreservesFetchAndXhrBehavior() {
    const source = `
// content.js v7 — document_start network interceptor
(function () {
  if (window.__amInstalled) return;
  window.__amInstalled = true;
  window.__amCalls = [];

  function store(url, json) {
    if (!json || typeof json !== 'object') return;
    window.__amCalls.push({ url, json });
  }

  const _fetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await _fetch.apply(this, args);
    const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
    try { const text = await res.clone().text(); try { store(url, JSON.parse(text)); } catch (e) {} } catch (e) {}
    return res;
  };

  const _open = XMLHttpRequest.prototype.open;
  const _send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url, ...r) { this._amUrl = url; return _open.apply(this, [m, url, ...r]); };
  XMLHttpRequest.prototype.send = function (...a) {
    this.addEventListener('load', function () {
      try { store(this._amUrl || '', JSON.parse(this.responseText)); } catch (e) {}
    });
    return _send.apply(this, a);
  };
})();
`;
    const program = expectOk(javascript.parse(source));
    const filtered = javascript.filter([], program);
    assert.deepStrictEqual(filtered.errors, []);
    assert.deepStrictEqual(filtered.value, program);

    const harness = (interceptor: string) => `
        (async () => {
            const forwarded = [];
            const response = { clone() { return { text: async () => '{"ok":true}' }; } };
            const window = {
                async fetch(...args) {
                    if (this !== window) throw new Error("Lost fetch receiver");
                    forwarded.push(args);
                    return response;
                }
            };
            class XMLHttpRequest {
                open(...args) { this.openArgs = args; return "opened"; }
                send(...args) { this.sendArgs = args; this.load.call(this); return "sent"; }
                addEventListener(event, callback) { this.load = callback; }
            }
            ${interceptor}
            const installedFetch = window.fetch;
            ${interceptor}
            if (window.fetch !== installedFetch) throw new Error("Installed twice");
            for (const request of ["/string", {url: "/request"}, null]) {
                if (await window.fetch(request, {method: "GET"}) !== response) {
                    throw new Error("Lost response identity");
                }
            }
            const xhr = new XMLHttpRequest();
            xhr.responseText = '{"xhr":true}';
            const opened = xhr.open("POST", "/xhr", true, "user");
            const sent = xhr.send("body");
            return JSON.stringify({
                calls: window.__amCalls, forwarded,
                openArgs: xhr.openArgs, sendArgs: xhr.sendArgs, opened, sent
            });
        })()
    `;
    const expected = {
        calls: [
            { url: "/string", json: { ok: true } },
            { url: "/request", json: { ok: true } },
            { url: "", json: { ok: true } },
            { url: "/xhr", json: { xhr: true } },
        ],
        forwarded: [
            ["/string", { method: "GET" }],
            [{ url: "/request" }, { method: "GET" }],
            [null, { method: "GET" }],
        ],
        openArgs: ["POST", "/xhr", true, "user"],
        sendArgs: ["body"],
        opened: "opened",
        sent: "sent",
    };
    for (const input of [
        source,
        javascript.generate(filtered.value),
        javascript.generate(
            expectOk(javascript.parseTypeScript(source, "content.js")),
        ),
    ]) {
        const result: unknown = await runInNewContext(
            harness(input),
            {},
            { timeout: 1000 },
        );
        assert.ok(typeof result === "string");
        assert.deepStrictEqual(JSON.parse(result), expected);
    }
}

export function testOptionalChainsPreserveShortCircuitingAndReceivers() {
    for (const source of [
        "obj?.value",
        "obj?.[key]",
        "obj?.['value']",
        "fn?.(1)",
        "obj?.method(1)",
        "obj.method?.(1)",
        "obj?.method?.(1)",
        "obj?.[key]?.(1)",
        "obj?.nested.value",
        "(obj?.nested).value",
        "((obj?.nested)).value",
        "(obj?.method)(1)",
    ]) {
        const generated = generateProgram(expectOk(parse(`${source};`)));
        const evaluate = (input: string, value: string): unknown =>
            runInNewContext(`
            const obj = ${value};
            const key = "method";
            const fn = null;
            try { JSON.stringify({value: eval(${JSON.stringify(input)})}); }
            catch (error) { error.name; }
        `);
        for (const value of [
            "null",
            "({value: 7, nested: {value: 3}, method(x) { return this.value + x; }})",
            "({method: null})",
        ]) {
            assert.strictEqual(
                evaluate(generated, value),
                evaluate(source, value),
                source,
            );
        }
    }
}

export function testFunctionExpressionsKeepNamesThisAndRestParameters() {
    const expression = expectOk(
        parseExpression(
            "function named(first, ...rest) { return [this.value, named.name, first, rest]; }",
        ),
    );
    assert.strictEqual(expression.kind, "FunctionExpression");
    const program = expectOk(
        parse(`
        const obj = {value: 7};
        obj.fn = function named(first, ...rest) { return [this.value, named.name, first, rest, arguments.length]; };
        obj.fn.call(obj, 1, 2, 3);
    `),
    );
    const serialized: unknown = runInNewContext(
        `JSON.stringify(eval(${JSON.stringify(generateProgram(program))}))`,
    );
    assert.ok(typeof serialized === "string");
    assert.deepStrictEqual(JSON.parse(serialized), [7, "named", 1, [2, 3], 3]);
    const typed = expectOk(
        parse(
            "obj.fn = function named(...args: number[]): number { return args.length; };",
        ),
    );
    assert.match(
        generateTypeScriptProgram(typed),
        /function named\(\.\.\.args: number\[\]\): number/,
    );
    assert.match(generateProgram(typed), /function named\(\.\.\.args\)/);
    for (const source of [
        "function f(...args) { return args.length; } f(1, 2);",
        "const f = (...args) => { return args.length; }; f(1, 2);",
        "const obj = {f(...args) { return args.length; }}; obj.f(1, 2);",
        "class C { f(...args) { return args.length; } } new C().f(1, 2);",
    ]) {
        assert.strictEqual(
            runInNewContext(generateProgram(expectOk(parse(source)))),
            2,
        );
    }
    assert.strictEqual(
        typeof runInNewContext(
            generateProgram(expectOk(parse("(function () {});"))),
        ),
        "function",
    );
}

export function testClassExpressionsPreserveBehaviorAndExpressionContexts() {
    const anonymous = expectOk(parseExpression("class {}"));
    assert.strictEqual(anonymous.kind, "ClassExpression");
    assert.strictEqual(anonymous.name, null);
    const named = expectOk(parseExpression("class Inner extends Base {}"));
    assert.strictEqual(named.kind, "ClassExpression");
    assert.strictEqual(named.name, "Inner");
    assert.strictEqual(named.superClass?.kind, "NameLookupExpression");

    for (const source of [
        "const C = class { value() { return 7; } }; new C().value();",
        "const C = class {}; C.name;",
        "const C = class Inner { static nameOfClass() { return Inner.name; } }; C.nameOfClass();",
        "class Base { value() { return 3; } } const C = class extends Base { value() { return super.value() + 2; } }; new C().value();",
        "class A { value() { return 1; } } class B { value() { return 2; } } const C = class extends (true ? A : B) {}; new C().value();",
        "(class { static value() { return 9; } }).value();",
        "new (class { value() { return 4; } })().value();",
        "(class {});",
    ]) {
        const generated = generateProgram(expectOk(parse(source)));
        const actual: unknown = runInNewContext(generated);
        const expected: unknown = runInNewContext(source);
        assert.strictEqual(
            typeof actual === "function" ? typeof actual : actual,
            typeof expected === "function" ? typeof expected : expected,
            source,
        );
        expectOk(parse(generated));
    }
}

export function testClassExpressionTypesAndFiltering() {
    const program = expectOk(
        parse(
            "const Box = class Box<T> { value!: T; get(value: T): T { return value; } };",
        ),
    );
    const typed = generateTypeScriptProgram(program);
    assert.match(typed, /class Box<a>/);
    assert.match(typed, /value!: a/);
    assert.match(typed, /get\(value: a\): a/);
    expectOk(parse(typed));
    const js = generateProgram(program);
    assert.doesNotMatch(js, /: a|<a>|!:/);
    expectOk(parse(js));

    const genericBase = expectOk(
        parse("class Base<T> {} const C = class<T> extends Base<T> {};"),
    );
    assert.match(generateTypeScriptProgram(genericBase), /extends Base<a>/);
    assert.doesNotMatch(generateProgram(genericBase), /<a>/);
    expectOk(parse(generateTypeScriptProgram(genericBase)));

    const classProgram = expectOk(
        parse("const C = class extends makeBase() { method() { effect(); } };"),
    );
    const unchanged = javascript.filter([], classProgram);
    assert.deepStrictEqual(unchanged.value, classProgram);
    assert.deepStrictEqual(unchanged.errors, []);
    assert.strictEqual(javascript.checkPurity(classProgram), "HasSideEffects");
    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) =>
                    node.kind !== "FunctionCallExpression" ||
                    node.functionName !== "effect",
                reason: "No effects",
            },
        ],
        classProgram,
    );
    assert.strictEqual(filtered.errors.length, 1);
    assert.doesNotMatch(generateProgram(filtered.value), /effect/);
    const noBase = javascript.filter(
        [
            {
                shouldKeep: (node) =>
                    node.kind !== "FunctionCallExpression" ||
                    node.functionName !== "makeBase",
                reason: "No base factory",
            },
        ],
        classProgram,
    );
    assert.strictEqual(noBase.errors.length, 1);
    assert.deepStrictEqual(noBase.value, []);
}

export function testJavaScriptTupleInferencePreservesOptionalAndRestElements() {
    const [declaration] = expectOk(
        javascript.parseTypeScript(
            "/** @type {[number, string?, ...boolean[]]} */ const tuple = [1];",
            "tuple.js",
        ),
    );
    const type = declaration.inferredType;
    assert.ok(type?.kind === "TupleType");
    assert.deepStrictEqual(
        type.elements.map(({ optional, rest }) => ({ optional, rest })),
        [
            { optional: false, rest: false },
            { optional: true, rest: false },
            { optional: false, rest: true },
        ],
    );
}

export function testTsParseNumberExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("42")), {
        kind: "NumberExpression",
        value: 42,
    });
    assert.deepStrictEqual(expectOk(parseExpression("-1")), {
        kind: "NumberExpression",
        value: -1,
    });
}

export function testTsParseImportKeywordExpression() {
    assert.deepStrictEqual(parse('import appState from "./state";'), {
        kind: "Ok",
        value: [
            {
                kind: "ImportStatement",
                defaultImport: "appState",
                namedImports: [],
                source: "./state",
            },
        ],
    });
}

export function testTsParseExportKeywordExpression() {
    assert.deepStrictEqual(parse("export const count = 1;"), {
        kind: "Ok",
        value: [
            {
                kind: "ExportDeclarationStatement",
                jsDoc: [],
                declaration: {
                    kind: "ConstStatement",
                    jsDoc: [],
                    name: "count",
                    value: { kind: "NumberExpression", value: 1 },
                },
            },
        ],
    });
}

export function testTsParseAsyncKeywordExpression() {
    assert.deepStrictEqual(
        parse("async function loadData() { return result; }"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    isAsync: true,
                    name: "loadData",
                    parameters: [],
                    body: [
                        {
                            kind: "ReturnStatement",
                            value: {
                                kind: "NameLookupExpression",
                                name: "result",
                            },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseAwaitKeywordExpression() {
    const result = expectOk(
        parse("async function loadData() { return await data; }"),
    );
    const [fn] = result;
    assert.deepStrictEqual(fn, {
        kind: "FunctionDeclaration",
        jsDoc: [],
        isAsync: true,
        name: "loadData",
        parameters: [],
        body: [
            {
                kind: "ReturnStatement",
                value: {
                    kind: "AwaitExpression",
                    value: { kind: "NameLookupExpression", name: "data" },
                },
            },
        ],
    });
}

export function testTsParseNegationExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("!inBattle")), {
        kind: "NegationExpression",
        value: { kind: "NameLookupExpression", name: "inBattle" },
    });
}

export function testTsParseThisKeywordExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("this")), {
        kind: "ThisExpression",
    });
}

export function testTsParseNewKeywordExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("new Date()")), {
        kind: "NewExpression",
        callee: { kind: "NameLookupExpression", name: "Date" },
        arguments: [],
    });
}

export function testTsParseTryKeywordExpression() {
    assert.deepStrictEqual(
        parse("try { const value = 1; } catch (err) { throw err; }"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "TryCatchStatement",
                    catchParameter: "err",
                    tryBlock: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "value",
                            value: { kind: "NumberExpression", value: 1 },
                        },
                    ],
                    catchBlock: [
                        {
                            kind: "ThrowStatement",
                            value: {
                                kind: "NameLookupExpression",
                                name: "err",
                            },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseThrowKeywordExpression() {
    assert.deepStrictEqual(parse("throw reason;"), {
        kind: "Ok",
        value: [
            {
                kind: "ThrowStatement",
                value: { kind: "NameLookupExpression", name: "reason" },
            },
        ],
    });
}

export function testTsParseDefaultKeywordExpression() {
    assert.deepStrictEqual(parse("export default currentTheme;"), {
        kind: "Ok",
        value: [
            {
                kind: "ExportDefaultStatement",
                jsDoc: [],
                value: { kind: "NameLookupExpression", name: "currentTheme" },
            },
        ],
    });
}

export function testTsParseStringLiteralExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("`hello`")), {
        kind: "StringLiteralExpression",
        values: [{ kind: "StringExpression", value: "hello" }],
    });
}

export function testTemplateInterpolationIsAnExpression() {
    assert.deepStrictEqual(
        expectOk(parseExpression('`before ${fetch("x")} after`')),
        {
            kind: "StringLiteralExpression",
            values: [
                { kind: "StringExpression", value: "before " },
                {
                    kind: "FunctionCallExpression",
                    functionName: "fetch",
                    arguments: [{ kind: "StringExpression", value: "x" }],
                },
                { kind: "StringExpression", value: " after" },
            ],
        },
    );
}

export function testTsParseTaggedTemplateExpression() {
    assert.deepStrictEqual(expectOk(parseExpression("sql`select ${userId}`")), {
        kind: "TaggedTemplateExpression",
        tag: { kind: "NameLookupExpression", name: "sql" },
        template: {
            kind: "StringLiteralExpression",
            values: [
                { kind: "StringExpression", value: "select " },
                { kind: "NameLookupExpression", name: "userId" },
                { kind: "StringExpression", value: "" },
            ],
        },
    });
}

export function testTsParseBasicAddition() {
    assert.deepStrictEqual(expectOk(parse("1 + 2")), [
        {
            kind: "AdditionExpression",
            left: { kind: "NumberExpression", value: 1 },
            right: { kind: "NumberExpression", value: 2 },
        },
    ]);
}

export function testTsParseArithmeticWithPrecedence() {
    assert.deepStrictEqual(expectOk(parse("1 + 2 * 3")), [
        {
            kind: "AdditionExpression",
            left: { kind: "NumberExpression", value: 1 },
            right: {
                kind: "MultiplicationExpression",
                left: { kind: "NumberExpression", value: 2 },
                right: { kind: "NumberExpression", value: 3 },
            },
        },
    ]);
}

export function testTsParseProgramWithStatementAndExpression() {
    assert.deepStrictEqual(expectOk(parse("const x = []; console.log(x);")), [
        {
            kind: "ConstStatement",
            jsDoc: [],
            name: "x",
            value: { kind: "ArrayExpression", elements: [] },
        },
        {
            kind: "ObjectMethodCallExpression",
            object: { kind: "NameLookupExpression", name: "console" },
            method: { kind: "NameLookupExpression", name: "log" },
            arguments: [{ kind: "NameLookupExpression", name: "x" }],
        },
    ]);
}

export function testTsParseArrayAndObjectExpressions() {
    assert.deepStrictEqual(expectOk(parseExpression("[1, 2]")), {
        kind: "ArrayExpression",
        elements: [
            { kind: "NumberExpression", value: 1 },
            { kind: "NumberExpression", value: 2 },
        ],
    });

    assert.deepStrictEqual(expectOk(parseExpression('{ a: 1, "b": 2 }')), {
        kind: "ObjectExpression",
        properties: {
            a: { kind: "NumberExpression", value: 1 },
            b: { kind: "NumberExpression", value: 2 },
        },
    });
}

export function testTsParseShorthandObjectProperty() {
    assert.deepStrictEqual(expectOk(parseExpression("{ namespace, a: 1 }")), {
        kind: "ObjectExpression",
        properties: {
            namespace: { kind: "NameLookupExpression", name: "namespace" },
            a: { kind: "NumberExpression", value: 1 },
        },
    });
}

export function testTsParseConditionalSpreadAndNullish() {
    assert.deepStrictEqual(expectOk(parseExpression("a ? b : c")), {
        kind: "ConditionalExpression",
        condition: { kind: "NameLookupExpression", name: "a" },
        whenTrue: { kind: "NameLookupExpression", name: "b" },
        whenFalse: { kind: "NameLookupExpression", name: "c" },
    });
    assert.deepStrictEqual(expectOk(parseExpression("a ?? b")), {
        kind: "NullishCoalescingExpression",
        left: { kind: "NameLookupExpression", name: "a" },
        right: { kind: "NameLookupExpression", name: "b" },
    });
    assert.deepStrictEqual(expectOk(parseExpression("{ ...a, b: 1 }")), {
        kind: "ObjectExpression",
        properties: {
            "...0": {
                kind: "SpreadExpression",
                value: { kind: "NameLookupExpression", name: "a" },
            },
            b: { kind: "NumberExpression", value: 1 },
        },
    });
}

export function testTsParseSwitchAsIfChain() {
    const result = expectOk(
        parse(
            'switch (x) { case "a": case "b": f(); break; case "c": g(); break; default: h(); }',
        ),
    );
    assert.strictEqual(result.length, 1);
    const first = result[0];
    assert.strictEqual(first.kind, "IfStatement");
    assert.strictEqual(first.condition.kind, "OrExpression");
    assert.ok(first.elseIf);
    assert.strictEqual(first.elseIf.condition.kind, "EqualityExpression");
    assert.strictEqual(first.elseIf.elseBranch?.length, 1);
}

export function testTsParseSwitchFallthroughRepeatsFollowingBodies() {
    const [node] = expectOk(
        parse("switch (x) { case 1: f(); case 2: g(); break; }"),
    );
    assert.strictEqual(node.kind, "IfStatement");
    assert.strictEqual(node.thenBranch.length, 2);
    assert.strictEqual(node.elseIf?.thenBranch.length, 1);
}

export function testTsParseDestructuringDesugars() {
    const params = expectOk(parse("const f = ([k, v]) => k;"));
    assert.deepStrictEqual(params, [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            isAsync: false,
            name: "f",
            parameters: ["__param_0"],
            body: [
                {
                    kind: "ConstStatement",
                    jsDoc: [],
                    name: "k",
                    value: {
                        kind: "ArrayAccessExpression",
                        array: {
                            kind: "NameLookupExpression",
                            name: "__param_0",
                        },
                        index: { kind: "NumberExpression", value: 0 },
                    },
                },
                {
                    kind: "ConstStatement",
                    jsDoc: [],
                    name: "v",
                    value: {
                        kind: "ArrayAccessExpression",
                        array: {
                            kind: "NameLookupExpression",
                            name: "__param_0",
                        },
                        index: { kind: "NumberExpression", value: 1 },
                    },
                },
                {
                    kind: "LetStatement",
                    jsDoc: [],
                    name: "result",
                    value: { kind: "NameLookupExpression", name: "k" },
                },
            ],
        },
    ]);

    const declaration = expectOk(parse("const { a } = obj;"));
    assert.strictEqual(declaration.length, 2);
    assert.deepStrictEqual(declaration[1], {
        kind: "ConstStatement",
        jsDoc: [],
        name: "a",
        value: {
            kind: "ObjectPropertyExpression",
            object: { kind: "NameLookupExpression", name: "__destructure_0" },
            property: { kind: "NameLookupExpression", name: "a" },
        },
    });
}

export function testTsParseSpreadElements() {
    assert.deepStrictEqual(expectOk(parseExpression("f(...a, 1)")), {
        kind: "FunctionCallExpression",
        functionName: "f",
        arguments: [
            {
                kind: "SpreadExpression",
                value: { kind: "NameLookupExpression", name: "a" },
            },
            { kind: "NumberExpression", value: 1 },
        ],
    });
    assert.deepStrictEqual(expectOk(parseExpression("[...a]")), {
        kind: "ArrayExpression",
        elements: [
            {
                kind: "SpreadExpression",
                value: { kind: "NameLookupExpression", name: "a" },
            },
        ],
    });
}

export function testTsParseReExports() {
    assert.deepStrictEqual(
        parse('export { a, type B } from "./x.ts"; export * from "./y.ts";'),
        {
            kind: "Ok",
            value: [
                {
                    kind: "ExportFromStatement",
                    names: ["a"],
                    source: "./x.ts",
                },
                { kind: "ExportFromStatement", names: null, source: "./y.ts" },
            ],
        },
    );
}

export function testTsParseRegexLiteral() {
    assert.deepStrictEqual(expectOk(parseExpression("/a+/gi.test(s)")), {
        kind: "ObjectMethodCallExpression",
        object: { kind: "RegexExpression", source: "/a+/gi" },
        method: { kind: "NameLookupExpression", name: "test" },
        arguments: [{ kind: "NameLookupExpression", name: "s" }],
    });
}

export function testTsParseAdditionalOperators() {
    const kinds = (source: string) => expectOk(parseExpression(source)).kind;
    assert.strictEqual(kinds("a % b"), "ModuloExpression");
    assert.strictEqual(kinds("a instanceof B"), "InstanceOfExpression");
    assert.strictEqual(kinds("a & b"), "BitwiseExpression");
    assert.strictEqual(kinds("a ** b"), "BitwiseExpression");
    assert.deepStrictEqual(expectOk(parseExpression("-x")), {
        kind: "UnaryExpression",
        operator: "-",
        value: { kind: "NameLookupExpression", name: "x" },
    });
    assert.deepStrictEqual(expectOk(parseExpression("(a ?? b).c")), {
        kind: "ObjectPropertyExpression",
        object: {
            kind: "ParenthesizedExpression",
            value: {
                kind: "NullishCoalescingExpression",
                left: { kind: "NameLookupExpression", name: "a" },
                right: { kind: "NameLookupExpression", name: "b" },
            },
        },
        property: { kind: "NameLookupExpression", name: "c" },
    });
}

export function testRemainingCompoundAssignmentsRoundTripAndEvaluateOnce() {
    for (const operator of ["*=", "/=", "%=", "**=", "<<=", ">>=", ">>>="]) {
        const source = `getObject()[getKey()] ${operator} (first(), operand())`;
        const expression = expectOk(parseExpression(source));
        assert.strictEqual(expression.kind, "AssignmentExpression");
        assert.strictEqual(expression.operator, operator);
        const generated = generateProgram([expression]);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );

        const execute = (code: string) => {
            const calls: string[] = [];
            const object = { value: 24 };
            const result: unknown = runInNewContext(code, {
                getObject: () => (calls.push("object"), object),
                getKey: () => (calls.push("key"), "value"),
                first: () => calls.push("first"),
                operand: () => (calls.push("operand"), 2),
            });
            return { result, value: object.value, calls };
        };
        assert.deepStrictEqual(execute(generated), execute(source));

        const typed = expectOk(
            javascript.parseTypeScript(
                `let value: number = 24; value ${operator} 2;`,
                "example.ts",
            ),
        );
        assert.ok(
            generateTypeScriptProgram(typed).includes(`value ${operator} 2`),
        );
        expectOk(parse(generateTypeScriptProgram(typed)));
    }
}

export function testComplexUpdateTargetsAndCommaAssignments() {
    for (const source of [
        "getObject()[getKey()] += (first(), operand())",
        "getObject()[getKey()] -= (first(), operand())",
        "getObject()[getKey()]++",
        "getObject()[getKey()]--",
        "++getObject()[getKey()]",
        "--getObject()[getKey()]",
        "getObject()[getKey()] = (first(), operand())",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression]);
        const execute = (code: string) => {
            const calls: string[] = [];
            const object = { value: 8 };
            const result: unknown = runInNewContext(code, {
                getObject: () => (calls.push("object"), object),
                getKey: () => (calls.push("key"), "value"),
                first: () => calls.push("first"),
                operand: () => (calls.push("operand"), 2),
            });
            return { result, value: object.value, calls };
        };
        assert.deepStrictEqual(execute(generated), execute(source));
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
        assert.strictEqual(
            javascript.checkPurity([expression]),
            "HasSideEffects",
        );
        const filtered = javascript.filter(
            [
                {
                    shouldKeep: (node) =>
                        node.kind !== "FunctionCallExpression" ||
                        node.functionName !== "getKey",
                    reason: "No key calls",
                },
            ],
            [expression],
        );
        assert.strictEqual(filtered.value.length, 0);
        assert.strictEqual(filtered.errors.length, 1);
    }
}

export function testUpdatesPreserveTypeScriptTargetAssertions() {
    const source =
        "let object: { value: number } | null = null; object!.value++; ++object!.value; object!.value += 1;";
    const program = expectOk(javascript.parseTypeScript(source, "example.ts"));
    const generated = generateTypeScriptProgram(program);
    assert.match(generated, /object!\.value\+\+/);
    assert.match(generated, /\+\+object!\.value/);
    assert.match(generated, /object!\.value \+= 1/);
    expectOk(javascript.parseTypeScript(generated, "example.ts"));
}

export function testOperatorParenthesesPreserveEvaluation() {
    for (const source of [
        "(-2) ** 2",
        "(-0) ** 3",
        "(-x) ** 2",
        "-(-2)",
        "-(-0)",
        "(a ? b : c) ? d : e",
        "(a = b) ? d : e",
        "a ? (b(), c()) : d",
        "a ? b : (c(), d)",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression]);
        expectOk(parseExpression(generated));
        const b = () => 1;
        const c = () => 2;
        const context = () => ({ x: 2, a: true, b, c, d: 3, e: 4 });
        assert.strictEqual(
            runInNewContext(generated, context()),
            runInNewContext(source, context()),
        );
    }
}

export function testTsParseTryFinallyAndImportForms() {
    const [tryNode] = expectOk(parse("try { a(); } finally { b(); }"));
    assert.strictEqual(tryNode.kind, "TryFinallyStatement");
    assert.deepStrictEqual(
        expectOk(parse('import * as ns from "m"; import { a as b } from "m";')),
        [
            { kind: "ImportNamespaceStatement", name: "ns", source: "m" },
            {
                kind: "ImportStatement",
                defaultImport: null,
                namedImports: ["a as b"],
                source: "m",
            },
        ],
    );
}

export function testTsParseDestructuringDefaultsRestAndForOf() {
    const [declaration] = expectOk(parse("const [a, ...rest] = xs;"));
    assert.strictEqual(declaration.kind, "ConstStatement");
    const loop = expectOk(parse("for (const [k, v] of xs) { f(k, v); }"))[0];
    assert.strictEqual(loop.kind, "ForInOfLoop");
    assert.strictEqual(loop.body.length, 1);
    expectOk(parse("function f(a = 1, { b } = c) { return a; }"));
    expectOk(parse("const o = { [k]: 1 };"));
}

export function testTsParseObjectRestDestructuringRoundTrips() {
    const sources = [
        `const { a, nested: { b }, ...rest } = { a: 1, nested: { b: 2 }, c: 3 };
         a + ":" + b + ":" + rest.c;`,
        `const pick = ({ a, ...rest }) => { return rest.b; };
         pick({ a: 1, b: 2 });`,
        `var { a, ...rest } = { a: 1, b: 2 };
         a + ":" + rest.b;`,
    ];

    for (const source of sources) {
        const generated = generateProgram(expectOk(parse(source)));
        assert.deepStrictEqual(
            JSON.stringify(runInNewContext(generated)),
            JSON.stringify(runInNewContext(source)),
        );
        expectOk(parse(generated));
    }

    const exported = generateProgram(
        expectOk(parse("export const { value, ...rest } = source;")),
    );
    assert.match(exported, /export const \{ value: value, \.\.\.rest \} =/);
    expectOk(parse(exported));
}

export function testDestructuringVariableDeclarationsCanBeCombinedAndExported() {
    const source =
        "const head = 0, { value: nested = 3 } = { value: undefined }, [last] = [4], tail = 5; [head, nested, last, tail];";
    const generated = generateProgram(expectOk(parse(source)));
    assert.deepStrictEqual(
        JSON.stringify(runInNewContext(generated)),
        JSON.stringify(runInNewContext(source)),
    );
    expectOk(parse(generated));

    const exported = generateProgram(
        expectOk(parse("export const plain = 1, { value } = source;")),
    );
    assert.match(exported, /export const plain = 1;/);
    assert.match(exported, /export const value = __destructure_\d+\.value;/);
    assert.match(exported, /const __destructure_\d+ = source;/);
    assert.doesNotMatch(exported, /export const __destructure_/);
    expectOk(parse(exported));
}

export function testTsParseLooseEqualityTypeofAndObjectMembers() {
    assert.strictEqual(
        expectOk(parseExpression("a == b")).kind,
        "LooseEqualityExpression",
    );
    assert.strictEqual(
        expectOk(parseExpression("a != b")).kind,
        "LooseInequalityExpression",
    );
    assert.deepStrictEqual(expectOk(parseExpression("typeof x")), {
        kind: "UnaryExpression",
        operator: "typeof",
        value: { kind: "NameLookupExpression", name: "x" },
    });
    assert.deepStrictEqual(expectOk(parseExpression("++i")), {
        kind: "PrefixIncrementExpression",
        variable: "i",
    });
    const object = expectOk(
        parseExpression("{ m(a) { return a; }, get v() { return 1; } }"),
    );
    assert.strictEqual(object.kind, "ObjectExpression");
    assert.deepStrictEqual(Object.keys(object.properties), ["m", "get v"]);
}

export function testTsGenerateKeepsNeededParentheses() {
    const roundTrip = (source: string) => {
        const program = expectOk(parse(source));
        return generateProgram(program).trim().replace(/;$/, "") + ";";
    };
    assert.strictEqual(roundTrip("(a + b) * c;"), "(a + b) * c;");
    assert.strictEqual(roundTrip("a - (b - c);"), "a - (b - c);");
    assert.strictEqual(roundTrip("(a || b) ?? c;"), "(a || b) ?? c;");
    assert.strictEqual(roundTrip("(a & b) | c;"), "a & b | c;");
    assert.strictEqual(roundTrip("(a | b) & c;"), "(a | b) & c;");
    assert.strictEqual(roundTrip("!(a && b);"), "!(a && b);");
    assert.strictEqual(roundTrip("a && (b || c);"), "a && (b || c);");
}

export function testTsParseGenericCallTargetsAndVoid() {
    const iife = expectOk(parseExpression("(() => 1)()"));
    assert.strictEqual(iife.kind, "CallExpression");
    assert.strictEqual(
        generateProgram([iife]).trim().replace(/;$/, ""),
        "(() => 1)()",
    );
    assert.strictEqual(
        generateProgram([expectOk(parseExpression("(0, f)(a)"))])
            .trim()
            .replace(/;$/, ""),
        "(0, f)(a)",
    );
    assert.deepStrictEqual(expectOk(parseExpression("void 0")), {
        kind: "UnaryExpression",
        operator: "void",
        value: { kind: "NumberExpression", value: 0 },
    });
}

export function testTsParseFunctionAndMemberExpressions() {
    assert.deepStrictEqual(expectOk(parseExpression("sum(1, 2)")), {
        kind: "FunctionCallExpression",
        functionName: "sum",
        arguments: [
            { kind: "NumberExpression", value: 1 },
            { kind: "NumberExpression", value: 2 },
        ],
    });

    assert.deepStrictEqual(expectOk(parseExpression("obj.key")), {
        kind: "ObjectPropertyExpression",
        object: { kind: "NameLookupExpression", name: "obj" },
        property: { kind: "NameLookupExpression", name: "key" },
    });

    assert.deepStrictEqual(expectOk(parseExpression("arr[0]")), {
        kind: "ArrayAccessExpression",
        array: { kind: "NameLookupExpression", name: "arr" },
        index: { kind: "NumberExpression", value: 0 },
    });

    assert.deepStrictEqual(expectOk(parseExpression('obj["key"]')), {
        kind: "ObjectPropertyExpression",
        object: { kind: "NameLookupExpression", name: "obj" },
        property: {
            kind: "StringLiteralExpression",
            values: [{ kind: "StringExpression", value: "key" }],
        },
    });

    assert.deepStrictEqual(
        expectOk(parseExpression("quiz.innerHTML = questions")),
        {
            kind: "AssignmentExpression",
            target: {
                kind: "ObjectPropertyExpression",
                object: { kind: "NameLookupExpression", name: "quiz" },
                property: { kind: "NameLookupExpression", name: "innerHTML" },
            },
            value: { kind: "NameLookupExpression", name: "questions" },
        },
    );

    assert.deepStrictEqual(
        expectOk(parseExpression("battleLog.innerHTML += damage")),
        {
            kind: "IncreaseExpression",
            variable: "battleLog.innerHTML",
            amount: { kind: "NameLookupExpression", name: "damage" },
        },
    );
}

export function testDestructuringAssignmentsRoundTrip() {
    const cases = [
        `let first = 0;
         let rest = [];
         [first, , ...rest] = [1, 2, 3, 4];
         first + ":" + rest.join(",");`,
        `let value = 0;
         ({ value } = { value: 7 });
         value;`,
        `let keyCalls = 0;
         let fallbackCalls = 0;
         let value = 0;
         function getKey() { keyCalls++; return "value"; }
         function fallback() { fallbackCalls++; return 4; }
         ({ [getKey()]: value = fallback() } = { value: 9 });
         value + ":" + keyCalls + ":" + fallbackCalls;`,
    ];

    const expectedValues = ["1:3,4", 7, "9:1:0"];
    for (const [index, source] of cases.entries()) {
        const program = expectOk(parse(source));
        const generated = generateProgram(program);
        assert.strictEqual(runInNewContext(generated), expectedValues[index]);
        expectOk(parse(generated));
    }

    const arrayAssignment = expectOk(
        parseExpression("[first, ...rest] = values"),
    );
    assert.strictEqual(arrayAssignment.kind, "AssignmentExpression");
    if (arrayAssignment.kind !== "AssignmentExpression") {
        throw new Error("Expected an assignment expression");
    }
    assert.strictEqual(arrayAssignment.target.kind, "ForArrayPattern");

    const objectAssignment = expectOk(parseExpression("({ value } = source)"));
    assert.strictEqual(objectAssignment.kind, "AssignmentExpression");
    if (objectAssignment.kind !== "AssignmentExpression") {
        throw new Error("Expected an assignment expression");
    }
    assert.strictEqual(objectAssignment.target.kind, "ForObjectPattern");

    const effectfulTarget = expectOk(
        parse("let value = 0; ({ [effect()]: value } = source);"),
    );
    assert.strictEqual(
        javascript.checkPurity(effectfulTarget),
        "HasSideEffects",
    );
    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) => node.kind !== "FunctionCallExpression",
                reason: "No calls",
            },
        ],
        effectfulTarget,
    );
    assert.deepStrictEqual(
        filtered.value.map((node) => node.kind),
        ["LetStatement"],
    );
    assert.strictEqual(filtered.errors.length, 1);
}

export function testNullishAssignmentRoundTrip() {
    assert.deepStrictEqual(expectOk(parseExpression("value ??= fallback")), {
        kind: "AssignmentExpression",
        operator: "??=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "fallback" },
    });

    for (const source of [
        "value ??= fallback",
        "object.value ??= fallback",
        "object[key()] ??= fallback()",
        "value ??= other ??= fallback",
        "value ??= (first(), fallback())",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression])
            .trim()
            .replace(/;$/, "");
        assert.strictEqual(generated, source);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
    }
}

export function testLogicalAssignmentRoundTrip() {
    assert.deepStrictEqual(expectOk(parseExpression("value &&= fallback")), {
        kind: "AssignmentExpression",
        operator: "&&=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "fallback" },
    });
    assert.deepStrictEqual(expectOk(parseExpression("value ||= fallback")), {
        kind: "AssignmentExpression",
        operator: "||=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "fallback" },
    });

    for (const source of [
        "value &&= fallback",
        "object.value &&= fallback",
        "object[key()] &&= fallback()",
        "value &&= other &&= fallback",
        "value ||= fallback",
        "object.value ||= fallback",
        "object[key()] ||= fallback()",
        "value ||= other ||= fallback",
        "value ||= (first(), fallback())",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression])
            .trim()
            .replace(/;$/, "");
        assert.strictEqual(generated, source);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
    }

    const typed = expectOk(
        javascript.parseTypeScript(
            "let value: boolean; value &&= true; value ||= false;",
            "example.ts",
        ),
    );
    assert.match(generateTypeScriptProgram(typed), /value &&= true/);
    assert.match(generateTypeScriptProgram(typed), /value \|\|= false/);
}

export function testLogicalAssignmentsShortCircuitAndEvaluateTargetOnce() {
    const cases = [
        { operator: "&&=", initial: false, expected: false, callsRight: false },
        {
            operator: "&&=",
            initial: true,
            expected: "replacement",
            callsRight: true,
        },
        { operator: "||=", initial: true, expected: true, callsRight: false },
        {
            operator: "||=",
            initial: false,
            expected: "replacement",
            callsRight: true,
        },
    ];

    for (const testCase of cases) {
        const generated = generateProgram([
            expectOk(
                parseExpression(
                    `getObject()[getKey()] ${testCase.operator} fallback()`,
                ),
            ),
        ]);
        const calls: string[] = [];
        const object: { value: unknown } = { value: testCase.initial };
        const result: unknown = runInNewContext(generated, {
            getObject: () => {
                calls.push("object");
                return object;
            },
            getKey: () => {
                calls.push("key");
                return "value";
            },
            fallback: () => {
                calls.push("fallback");
                return "replacement";
            },
        });

        assert.strictEqual(result, testCase.expected);
        assert.strictEqual(object.value, testCase.expected);
        assert.deepStrictEqual(
            calls,
            testCase.callsRight
                ? ["object", "key", "fallback"]
                : ["object", "key"],
        );
    }
}

export function testNullishAssignmentShortCircuitsAndEvaluatesTargetOnce() {
    const expression = expectOk(
        parseExpression("getObject()[getKey()] ??= fallback()"),
    );
    const generated = generateProgram([expression]);
    for (const initial of [undefined, null, 0, false, ""]) {
        let objectCalls = 0;
        let keyCalls = 0;
        let fallbackCalls = 0;
        const object: { value: unknown } = { value: initial };

        function getObject() {
            objectCalls++;
            return object;
        }

        function getKey() {
            keyCalls++;
            return "value";
        }

        function fallback() {
            fallbackCalls++;
            return "replacement";
        }

        const result: unknown = runInNewContext(generated, {
            getObject,
            getKey,
            fallback,
        });
        const expected = initial ?? "replacement";
        assert.strictEqual(result, expected);
        assert.strictEqual(object.value, expected);
        assert.strictEqual(objectCalls, 1);
        assert.strictEqual(keyCalls, 1);
        assert.strictEqual(fallbackCalls, initial == null ? 1 : 0);
    }
}

export function testNullishAssignmentPreservesParenthesizedCommaValue() {
    const commaAssignment = generateProgram([
        expectOk(parseExpression("value ??= (first(), fallback())")),
    ]);
    const context = {
        value: null as number | null,
        first: () => 1,
        fallback: () => 2,
    };
    assert.strictEqual(runInNewContext(commaAssignment, context), 2);
    assert.strictEqual(context.value, 2);
}

export function testNullishAssignmentGeneratesTypeScript() {
    const typed = expectOk(
        javascript.parseTypeScript(
            "let value: string | undefined; value ??= 'default';",
            "example.ts",
        ),
    );
    assert.match(generateTypeScriptProgram(typed), /value \?\?= "default"/);
}

export function testBitwiseOrAssignmentRoundTrip() {
    assert.deepStrictEqual(expectOk(parseExpression("value |= flags")), {
        kind: "AssignmentExpression",
        operator: "|=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "flags" },
    });

    for (const source of [
        "value |= flags",
        "object.value |= flags",
        "object[key()] |= flags()",
        "value |= other |= flags",
        "value |= (first(), flags())",
        "(value |= flags) + 1",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression])
            .trim()
            .replace(/;$/, "");
        assert.strictEqual(generated, source);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
    }

    const typed = expectOk(
        javascript.parseTypeScript(
            "let value: number = 1; value |= 2;",
            "example.ts",
        ),
    );
    assert.match(generateTypeScriptProgram(typed), /value \|= 2/);
}

export function testBitwiseOrAssignmentEvaluatesTargetOnce() {
    const generated = generateProgram([
        expectOk(
            parseExpression("getObject()[getKey()] |= (first(), flags())"),
        ),
    ]);
    const calls: string[] = [];
    const object = { value: 4 };
    const result: unknown = runInNewContext(generated, {
        getObject: () => {
            calls.push("object");
            return object;
        },
        getKey: () => {
            calls.push("key");
            return "value";
        },
        first: () => {
            calls.push("first");
            return 0;
        },
        flags: () => {
            calls.push("flags");
            return 3;
        },
    });
    assert.strictEqual(result, 7);
    assert.strictEqual(object.value, 7);
    assert.deepStrictEqual(calls, ["object", "key", "first", "flags"]);
}

export function testBitwiseXorAssignmentRoundTrip() {
    assert.deepStrictEqual(expectOk(parseExpression("value ^= flags")), {
        kind: "AssignmentExpression",
        operator: "^=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "flags" },
    });

    for (const source of [
        "value ^= flags",
        "object.value ^= flags",
        "object[key()] ^= flags()",
        "value ^= other ^= flags",
        "value ^= (first(), flags())",
        "(value ^= flags) + 1",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression])
            .trim()
            .replace(/;$/, "");
        assert.strictEqual(generated, source);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
    }

    const typed = expectOk(
        javascript.parseTypeScript(
            "let value: number = 1; value ^= 2;",
            "example.ts",
        ),
    );
    assert.match(generateTypeScriptProgram(typed), /value \^= 2/);
}

export function testBitwiseAndAssignmentRoundTrip() {
    assert.deepStrictEqual(expectOk(parseExpression("value &= flags")), {
        kind: "AssignmentExpression",
        operator: "&=",
        target: { kind: "NameLookupExpression", name: "value" },
        value: { kind: "NameLookupExpression", name: "flags" },
    });

    for (const source of [
        "value &= flags",
        "object.value &= flags",
        "object[key()] &= flags()",
        "value &= other &= flags",
        "value &= (first(), flags())",
        "(value &= flags) + 1",
    ]) {
        const expression = expectOk(parseExpression(source));
        const generated = generateProgram([expression])
            .trim()
            .replace(/;$/, "");
        assert.strictEqual(generated, source);
        assert.deepStrictEqual(
            expectOk(parseExpression(generated)),
            expression,
        );
    }

    const typed = expectOk(
        javascript.parseTypeScript(
            "let value: number = 7; value &= 3;",
            "example.ts",
        ),
    );
    assert.match(generateTypeScriptProgram(typed), /value &= 3/);
}

export function testBitwiseXorAssignmentEvaluatesTargetOnce() {
    const generated = generateProgram([
        expectOk(
            parseExpression("getObject()[getKey()] ^= (first(), flags())"),
        ),
    ]);
    const calls: string[] = [];
    const object = { value: 6 };
    const result: unknown = runInNewContext(generated, {
        getObject: () => {
            calls.push("object");
            return object;
        },
        getKey: () => {
            calls.push("key");
            return "value";
        },
        first: () => {
            calls.push("first");
            return 0;
        },
        flags: () => {
            calls.push("flags");
            return 3;
        },
    });
    assert.strictEqual(result, 5);
    assert.strictEqual(object.value, 5);
    assert.deepStrictEqual(calls, ["object", "key", "first", "flags"]);
}

export function testTsParseIncrementAndDecrementExpressions() {
    assert.deepStrictEqual(expectOk(parseExpression("count++")), {
        kind: "IncrementExpression",
        variable: "count",
    });
    assert.deepStrictEqual(expectOk(parseExpression("count--")), {
        kind: "DecrementExpression",
        variable: "count",
    });
}

export function testTsParseArrowFunctionExpressions() {
    assert.deepStrictEqual(expectOk(parseExpression("(x) => x")), {
        kind: "ArrowFunctionExpression",
        isAsync: false,
        parameters: ["x"],
        body: { kind: "NameLookupExpression", name: "x" },
    });

    assert.deepStrictEqual(expectOk(parseExpression("(x) => { return x; }")), {
        kind: "ArrowFunctionExpression",
        isAsync: false,
        parameters: ["x"],
        body: [
            {
                kind: "ReturnStatement",
                value: { kind: "NameLookupExpression", name: "x" },
            },
        ],
    });
}

export function testTsParseLetAndConstStatements() {
    assert.deepStrictEqual(parse("let x = 1; const y = 2;"), {
        kind: "Ok",
        value: [
            {
                kind: "LetStatement",
                jsDoc: [],
                name: "x",
                value: { kind: "NumberExpression", value: 1 },
            },
            {
                kind: "ConstStatement",
                jsDoc: [],
                name: "y",
                value: { kind: "NumberExpression", value: 2 },
            },
        ],
    });
}

export function testTsParseLetDeclarationList() {
    assert.deepStrictEqual(parse("let col, row;"), {
        kind: "Ok",
        value: [{ kind: "LetListStatement", jsDoc: [], names: ["col", "row"] }],
    });
}

export function testVariableDeclarationListsPreserveInitializersAndOrder() {
    for (const source of [
        "const a = 1, b = a + 2; [a, b];",
        "let a, b = 2, c, d = b + 1; [a, b, c, d];",
        "function f() { if (true) { var a = 1, b = a + 1; } return b; } f();",
        "const f = (x) => x + 1, result = f(2); result;",
    ]) {
        const generated = generateProgram(expectOk(parse(source)));
        assert.deepStrictEqual(
            JSON.stringify(runInNewContext(generated)),
            JSON.stringify(runInNewContext(source)),
        );
        expectOk(parse(generated));
    }

    const typed = expectOk(
        parse("export let a, b: number = 2, c: string = 'value';"),
    );
    const generatedTypeScript = generateTypeScriptProgram(typed);
    assert.match(
        generatedTypeScript,
        /export let a, b: number = 2, c: string = ["']value["'];/,
    );
    assert.doesNotMatch(generateProgram(typed), /: (number|string)/);
    expectOk(parse(generatedTypeScript));
}

export function testVariableDeclarationListInitializersAreFilteredAndInspected() {
    const program = expectOk(parse("const a = 1, b = effect();"));
    assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) => node.kind !== "FunctionCallExpression",
                reason: "No calls",
            },
        ],
        program,
    );
    assert.strictEqual(filtered.errors.length, 1);
    assert.doesNotMatch(generateProgram(filtered.value), /effect/);
}

export function testTsParseIfElseStatements() {
    assert.deepStrictEqual(
        parse("if (x) { let a = 1; } else { const b = 2; }"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "IfStatement",
                    condition: { kind: "NameLookupExpression", name: "x" },
                    thenBranch: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "a",
                            value: { kind: "NumberExpression", value: 1 },
                        },
                    ],
                    elseBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "b",
                            value: { kind: "NumberExpression", value: 2 },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseForLoop() {
    assert.deepStrictEqual(
        parse("for (let i = 0; i < 10; i++) { let x = i; }"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "ClassicForLoop",
                    init: {
                        kind: "LetStatement",
                        jsDoc: [],
                        name: "i",
                        value: { kind: "NumberExpression", value: 0 },
                    },
                    condition: {
                        kind: "LessThanExpression",
                        left: { kind: "NameLookupExpression", name: "i" },
                        right: { kind: "NumberExpression", value: 10 },
                    },
                    increment: { kind: "IncrementExpression", variable: "i" },
                    body: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "x",
                            value: { kind: "NameLookupExpression", name: "i" },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseForLoopWithMultipleInitializers() {
    const program = expectOk(
        parse("for (var r = 0, i; i = values[r]; r++) {}"),
    );
    assert.deepStrictEqual(program, [
        {
            kind: "ClassicForLoop",
            init: {
                kind: "ForLoopInit",
                declarationKind: "let",
                declarations: [
                    {
                        name: "r",
                        value: { kind: "NumberExpression", value: 0 },
                    },
                    { name: "i" },
                ],
            },
            condition: {
                kind: "AssignmentExpression",
                target: { kind: "NameLookupExpression", name: "i" },
                value: {
                    kind: "ArrayAccessExpression",
                    array: { kind: "NameLookupExpression", name: "values" },
                    index: { kind: "NameLookupExpression", name: "r" },
                },
            },
            increment: { kind: "IncrementExpression", variable: "r" },
            body: [],
        },
    ]);
    assert.strictEqual(
        generateProgram(program),
        "for (let r = 0, i; i = values[r]; r++) {}",
    );
}

export function testTsParseForLoopsWithOptionalClauses() {
    const cases = [
        ["for (;;) { break; }", "for (; ; ) {\n    break;\n}"],
        [
            "for (let i = 0;; i++) { break; }",
            "for (let i = 0; ; i++) {\n    break;\n}",
        ],
        [
            "for (let i = 0; i < 3;) { i++; }",
            "for (let i = 0; i < 3; ) {\n    i++;\n}",
        ],
        ["for (; ready; next()) {}", "for (; ready; next()) {}"],
        [
            "for (i = 0, j = 1; i < 3; i++, j++) {}",
            "for (i = 0, j = 1; i < 3; i++, j++) {}",
        ],
    ];

    for (const [source, expected] of cases) {
        const program = expectOk(parse(source));
        assert.strictEqual(generateProgram(program), expected);
        assert.deepStrictEqual(expectOk(parse(expected)), program);
        assert.deepStrictEqual(javascript.filter([], program).value, program);
    }

    const source = `
        let i = 0;
        let total = 0;
        for (i = 0; ; i++) {
            if (i === 2) continue;
            if (i === 4) break;
            total += i;
        }
        total;
    `;
    assert.strictEqual(
        runInNewContext(generateProgram(expectOk(parse(source)))),
        4,
    );
    assert.strictEqual(runInNewContext(source), 4);
}

export function testOptionalForClausesAreFilteredAndInspected() {
    for (const source of [
        "for (effect();; ) {}",
        "for (; effect(); ) {}",
        "for (;; effect()) {}",
    ]) {
        const program = expectOk(parse(source));
        assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
        const filtered = javascript.filter(
            [
                {
                    shouldKeep: (node) =>
                        node.kind !== "FunctionCallExpression",
                    reason: "No calls",
                },
            ],
            program,
        );
        assert.deepStrictEqual(filtered.value, []);
        assert.strictEqual(filtered.errors.length, 1);
    }
    assert.strictEqual(
        javascript.checkPurity(expectOk(parse("for (;;) { break; }"))),
        "Pure",
    );
}

export function testTsParseDatawrapperHeightListener() {
    expectOk(
        parse(
            "(function(){function e(){window.addEventListener(`message`,function(e){if(e.data[`datawrapper-height`]!==void 0){var t=document.querySelectorAll(`iframe`);for(var n in e.data[`datawrapper-height`])for(var r=0,i;i=t[r];r++)if(i.contentWindow===e.source){var a=e.data[`datawrapper-height`][n]+`px`;i.style.height=a}}})}e()})();",
        ),
    );
}

export function testTsParseForOfLoop() {
    assert.deepStrictEqual(parse("for (const x of y) { let z = x; }"), {
        kind: "Ok",
        value: [
            {
                kind: "ForInOfLoop",
                init: { declarationKind: "const", name: "x" },
                operator: "of",
                iterable: { kind: "NameLookupExpression", name: "y" },
                body: [
                    {
                        kind: "LetStatement",
                        jsDoc: [],
                        name: "z",
                        value: { kind: "NameLookupExpression", name: "x" },
                    },
                ],
            },
        ],
    });
}

export function testForInOfAssignmentTargetsRoundTrip() {
    const cases = [
        `let item = 0; let total = 0;
         for (item of [1, 2, 3]) { total += item; }
         total + item;`,
        `let key = ""; let result = "";
         for (key in { first: 1, second: 2 }) { result += key; }
         result + key;`,
        `let target = { value: 0 }; let count = 0;
         function getTarget() { count++; return target; }
         for (getTarget().value of [3, 5]) {}
         count + target.value;`,
        `let target = [0]; let index = 0;
         for (target[index++] of [3, 5]) {}
         target[0] + target[1] + index;`,
    ];
    for (const source of cases) {
        const program = expectOk(parse(source));
        const generated = generateProgram(program);
        assert.strictEqual(runInNewContext(generated), runInNewContext(source));
        expectOk(parse(generated));
        expectOk(parse(generateTypeScriptProgram(program)));
    }
}

export async function testForAwaitAssignmentTargetRoundTrip() {
    const source = `async function run() {
        let value = 0;
        for await (value of [Promise.resolve(2), Promise.resolve(3)]) {}
        return value;
    }
    run();`;
    const program = expectOk(parse(source));
    const generated = generateProgram(program);
    assert.match(generated, /for await \(value of/);
    assert.strictEqual(await runInNewContext(generated), 3);
    expectOk(parse(generated));
    const declaration = expectOk(
        parse("async function run(xs) { for await (const x of xs) {} }"),
    );
    assert.match(generateProgram(declaration), /for await \(const x of/);
    assert.strictEqual(javascript.checkPurity(declaration), "HasSideEffects");
}

export function testForInOfAssignmentTargetsAreFilteredAndInspected() {
    const program = expectOk(parse("for (target[index()] of values) {}"));
    assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
    const unchanged = javascript.filter([], program);
    assert.deepStrictEqual(unchanged.value, program);
    const filtered = javascript.filter(
        [
            {
                shouldKeep: (node) => node.kind !== "FunctionCallExpression",
                reason: "No calls",
            },
        ],
        program,
    );
    assert.deepStrictEqual(filtered.value, []);
    assert.strictEqual(filtered.errors.length, 1);
    const invalidReplacement = javascript.filter(
        [
            {
                shouldKeep: (node) =>
                    node.kind !== "NameLookupExpression" ||
                    node.name !== "target",
                reason: "No names",
                replacer: () => ({ kind: "NumberExpression", value: 1 }),
            },
        ],
        expectOk(parse("for (target of values) {}")),
    );
    assert.deepStrictEqual(invalidReplacement.value, []);
}

export function testForInOfAssignmentPurity() {
    for (const [source, expected] of [
        ["function run(items) { let x = 0; for (x of items) {} }", "Pure"],
        [
            "function run(items) { for (external of items) {} }",
            "ModifiesInputs",
        ],
        [
            "function run(items, target) { for (target.value of items) {} }",
            "ModifiesInputs",
        ],
    ] as const) {
        assert.strictEqual(
            javascript.checkPurity(expectOk(parse(source))),
            expected,
        );
    }
}

export function testForOfDestructuringRoundTripsAndPreservesBehavior() {
    const cases = [
        `let result = "";
         for (const [a = 9, , ...rest] of [new Set([null, 2, 3, 4])]) {
             result = a + ":" + rest.join(",");
         }
         result;`,
        `let result = "";
         let key = "x";
         for (let { [key]: value = 7, nested: { n }, ...rest } of
              [{ x: null, nested: { n: 4 }, other: 3 }]) {
             value = 5;
             result = value + ":" + n + ":" + rest.other;
         }
         result;`,
        `let a = 0; let rest = []; let target = [0]; let i = 0;
         for ([a = 5, target[i++], ...rest] of [[void 0, 2, 3, 4]]) {}
         a + ":" + target[0] + ":" + i + ":" + rest.join(",");`,
        `let value = 0; let rest = {}; let key = "x";
         for ({ [key]: value = 8, ...rest } of [{ x: null, other: 3 }]) {}
         value + ":" + rest.other;`,
        `let result = 0;
         for (const [,] of [[1], [2]]) { result++; }
         result;`,
        `function run() {
             for (var [value] of [[1], [2]]) {}
             return value;
         }
         run();`,
        `let value = 0;
         for (const [value = 1] of [[]]) { value; }
         value;`,
        `let result = false;
         for (const [value = { key: undefined }] of [[]]) {
             result = value.key === void 0;
         }
         result;`,
        `let a = 0; let b = 0; let calls = 0;
         for ({ a = (calls++, 5), x: b, x: a } of [{ x: 7 }]) {}
         a + ":" + b + ":" + calls;`,
        `let functions = [];
         for (let [value] of [[1], [2]]) {
             functions.push(() => value);
         }
         functions[0]() + ":" + functions[1]();`,
        `let value = 0; let rest = [];
         for ([{ item: [value = 3] }, ...rest] of [[{ item: [] }, 4, 5]]) {}
         value + ":" + rest.join(",");`,
        `let order = ""; let target = [0]; let rest = {};
         function key() { order += "k"; return "x"; }
         function index() { order += "i"; return 0; }
         function fallback() { order += "f"; return 4; }
         for ({ [key()]: target[index()] = fallback(), ...rest } of [{}]) {}
         order + ":" + target[0];`,
    ];
    for (const source of cases) {
        const program = expectOk(parse(source));
        const generated = generateProgram(program);
        assert.strictEqual(
            runInNewContext(generated),
            runInNewContext(source),
            generated,
        );
        expectOk(parse(generated));
        expectOk(parse(generateTypeScriptProgram(program)));
    }
}

export function testForOfDestructuringPreservesTypeScriptExpressions() {
    const source =
        "for (const [value = 0 as number] of items as number[][]) { value; }";
    const program = expectOk(parse(source));
    const typescript = generateTypeScriptProgram(program);
    assert.match(typescript, /0 as number/);
    assert.match(typescript, /items as number\[\]\[\]/);
    expectOk(parse(typescript));
    assert.doesNotMatch(generateProgram(program), / as number/);
}

export async function testForAwaitDestructuringRoundTrip() {
    const source = `async function run() {
        let total = 0;
        for await (const [value = 1] of [Promise.resolve([]), Promise.resolve([3])]) {
            total += value;
        }
        return total;
    }
    run();`;
    const generated = generateProgram(expectOk(parse(source)));
    assert.strictEqual(
        await runInNewContext(generated),
        await runInNewContext(source),
    );
    expectOk(parse(generated));
}

export function testForOfDestructuringFiltersAndInspectsExpressions() {
    for (const source of [
        "for (const [value = effect()] of items) {}",
        "for (const { [effect()]: value } of items) {}",
        "for ([target[effect()]] of items) {}",
        "for ([, target[effect()], ...rest] of items) {}",
    ]) {
        const program = expectOk(parse(source));
        assert.strictEqual(javascript.checkPurity(program), "HasSideEffects");
        assert.deepStrictEqual(javascript.filter([], program).value, program);
        const filtered = javascript.filter(
            [
                {
                    shouldKeep: (node) =>
                        node.kind !== "FunctionCallExpression",
                    reason: "No calls",
                },
            ],
            program,
        );
        assert.deepStrictEqual(filtered.value, []);
        assert.strictEqual(filtered.errors.length, 1);
    }
    assert.strictEqual(
        javascript.checkPurity(
            expectOk(
                parse(
                    "function run(items) { for (const [value] of items) { value; } }",
                ),
            ),
        ),
        "Pure",
    );
    assert.strictEqual(
        javascript.checkPurity(
            expectOk(
                parse(
                    "function run(items, target) { for ([target.value] of items) {} }",
                ),
            ),
        ),
        "ModifiesInputs",
    );
}

export function testTsParseFunctionDeclaration() {
    assert.deepStrictEqual(parse("function sum(a, b) { let x = a + b; }"), {
        kind: "Ok",
        value: [
            {
                kind: "FunctionDeclaration",
                jsDoc: [],
                name: "sum",
                isAsync: false,
                parameters: ["a", "b"],
                body: [
                    {
                        kind: "LetStatement",
                        jsDoc: [],
                        name: "x",
                        value: {
                            kind: "AdditionExpression",
                            left: { kind: "NameLookupExpression", name: "a" },
                            right: { kind: "NameLookupExpression", name: "b" },
                        },
                    },
                ],
            },
        ],
    });
}

export function testTsParseClassDeclarationWithMethods() {
    assert.deepStrictEqual(
        parse(
            "class FishFrog { constructor(name) { return; } async sayHi(person) { return person; } }",
        ),
        {
            kind: "Ok",
            value: [
                {
                    kind: "ClassDeclaration",
                    jsDoc: [],
                    name: "FishFrog",
                    superClass: null,
                    body: [
                        {
                            kind: "FunctionDeclaration",
                            jsDoc: [],
                            name: "constructor",
                            isAsync: false,
                            parameters: ["name"],
                            body: [{ kind: "ReturnStatement", value: null }],
                        },
                        {
                            kind: "FunctionDeclaration",
                            jsDoc: [],
                            name: "sayHi",
                            isAsync: true,
                            parameters: ["person"],
                            body: [
                                {
                                    kind: "ReturnStatement",
                                    value: {
                                        kind: "NameLookupExpression",
                                        name: "person",
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseClassDeclarationWithSuperClass() {
    assert.deepStrictEqual(parse("class FishFrog extends Animal {}"), {
        kind: "Ok",
        value: [
            {
                kind: "ClassDeclaration",
                jsDoc: [],
                name: "FishFrog",
                superClass: { kind: "NameLookupExpression", name: "Animal" },
                body: [],
            },
        ],
    });
}

export function testTsParseKeepsTypeAnnotations() {
    assert.deepStrictEqual(
        parse(
            "let retryCount: number = 3; const isReady: boolean = true; function formatName(name: string, count: number): string { return name; } const scale = (value: number): number => value; let finalName = value as string;",
        ),
        {
            kind: "Ok",
            value: [
                {
                    kind: "LetStatement",
                    jsDoc: [],
                    name: "retryCount",
                    typeAnnotation: { kind: "PrimitiveType", name: "number" },
                    value: { kind: "NumberExpression", value: 3 },
                },
                {
                    kind: "ConstStatement",
                    jsDoc: [],
                    name: "isReady",
                    typeAnnotation: { kind: "PrimitiveType", name: "boolean" },
                    value: { kind: "BooleanExpression", value: true },
                },
                {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    name: "formatName",
                    isAsync: false,
                    parameters: ["name", "count"],
                    parameterTypeAnnotations: [
                        { kind: "PrimitiveType", name: "string" },
                        { kind: "PrimitiveType", name: "number" },
                    ],
                    returnTypeAnnotation: {
                        kind: "PrimitiveType",
                        name: "string",
                    },
                    body: [
                        {
                            kind: "ReturnStatement",
                            value: {
                                kind: "NameLookupExpression",
                                name: "name",
                            },
                        },
                    ],
                },
                {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    name: "scale",
                    isAsync: false,
                    parameters: ["value"],
                    parameterTypeAnnotations: [
                        { kind: "PrimitiveType", name: "number" },
                    ],
                    returnTypeAnnotation: {
                        kind: "PrimitiveType",
                        name: "number",
                    },
                    body: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "result",
                            value: {
                                kind: "NameLookupExpression",
                                name: "value",
                            },
                        },
                    ],
                },
                {
                    kind: "LetStatement",
                    jsDoc: [],
                    name: "finalName",
                    value: {
                        kind: "NameLookupExpression",
                        name: "value",
                        typeScriptTypes: [
                            {
                                kind: "as",
                                type: {
                                    kind: "PrimitiveType",
                                    name: "string",
                                },
                            },
                        ],
                    },
                },
            ],
        },
    );
}

export function testTsParseVarUndefinedAsLetAndNull() {
    assert.deepStrictEqual(parse("var currentUser = undefined;"), {
        kind: "Ok",
        value: [
            {
                kind: "LetStatement",
                jsDoc: [],
                name: "currentUser",
                value: { kind: "NullExpression" },
            },
        ],
    });
}

export function testTsParseWhileAsForLoop() {
    assert.deepStrictEqual(
        parse("while (hasPendingSync) { let syncAttempt = retryCount; }"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "ClassicForLoop",
                    init: {
                        kind: "LetStatement",
                        jsDoc: [],
                        name: "__while_0",
                        value: { kind: "NumberExpression", value: 0 },
                    },
                    condition: {
                        kind: "NameLookupExpression",
                        name: "hasPendingSync",
                    },
                    increment: {
                        kind: "IncrementExpression",
                        variable: "__while_0",
                    },
                    body: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "syncAttempt",
                            value: {
                                kind: "NameLookupExpression",
                                name: "retryCount",
                            },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseDoWhileLoop() {
    assert.deepStrictEqual(
        parse("do { let x = count; } while (x < maxCount);"),
        {
            kind: "Ok",
            value: [
                {
                    kind: "DoWhileLoop",
                    condition: {
                        kind: "LessThanExpression",
                        left: { kind: "NameLookupExpression", name: "x" },
                        right: {
                            kind: "NameLookupExpression",
                            name: "maxCount",
                        },
                    },
                    body: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "x",
                            value: {
                                kind: "NameLookupExpression",
                                name: "count",
                            },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseWithReturnsErr() {
    const result = parse(
        "with (dashboardState) { const selectedTheme = themeName; }",
    );
    assert.strictEqual(result.kind, "Err");
}

export function testTsParseArrowFunctionExpressionAsFunctionDeclaration() {
    assert.deepStrictEqual(
        parse(
            "const buildInvoice = (subtotal, taxRate) => subtotal + taxRate;",
        ),
        {
            kind: "Ok",
            value: [
                {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    name: "buildInvoice",
                    isAsync: false,
                    parameters: ["subtotal", "taxRate"],
                    body: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "result",
                            value: {
                                kind: "AdditionExpression",
                                left: {
                                    kind: "NameLookupExpression",
                                    name: "subtotal",
                                },
                                right: {
                                    kind: "NameLookupExpression",
                                    name: "taxRate",
                                },
                            },
                        },
                    ],
                },
            ],
        },
    );
}

export function testTsParseReturnOutsideFunctionReturnsErr() {
    assert.strictEqual(parse("return total;").kind, "Err");
}

export function testTsParseBreakOutsideForLoopReturnsErr() {
    assert.strictEqual(parse("break;").kind, "Err");
}

export function testTsParseContinueOutsideForLoopReturnsErr() {
    assert.strictEqual(parse("continue;").kind, "Err");
}

export function testTsParseBreakAndContinueInsideFunctionWithoutForLoopReturnErr() {
    assert.strictEqual(parse("function stop() { break; }").kind, "Err");
    assert.strictEqual(parse("function next() { continue; }").kind, "Err");
}

export function testTsParseTypeDeclarationsAndEnums() {
    const result = expectOk(
        parse(
            'type ApiResponse<T> = { data: T; error?: string }; interface Result<T> extends ApiResponse<T> { ok: boolean; } enum Status { Ready = 1, Done = "done" }',
        ),
    );
    assert.deepStrictEqual(result, [
        {
            kind: "TypeAliasDeclaration",
            jsDoc: [],
            name: "ApiResponse",
            typeParameters: [{ kind: "GenericType", name: "a" }],
            type: {
                kind: "TypeRecord",
                properties: [
                    {
                        name: "data",
                        type: { kind: "GenericType", name: "a" },
                        optional: false,
                        readonly: false,
                    },
                    {
                        name: "error",
                        type: { kind: "PrimitiveType", name: "string" },
                        optional: true,
                        readonly: false,
                    },
                ],
            },
        },
        {
            kind: "InterfaceDeclaration",
            jsDoc: [],
            name: "Result",
            typeParameters: [{ kind: "GenericType", name: "a" }],
            extends: [
                {
                    kind: "TypeReference",
                    name: "ApiResponse",
                    typeArguments: [{ kind: "GenericType", name: "a" }],
                },
            ],
            members: [
                {
                    name: "ok",
                    type: { kind: "PrimitiveType", name: "boolean" },
                    optional: false,
                    readonly: false,
                },
            ],
        },
        {
            kind: "EnumDeclaration",
            jsDoc: [],
            name: "Status",
            isConst: false,
            members: [
                { name: "Ready", initializer: "1" },
                { name: "Done", initializer: '"done"' },
            ],
        },
    ]);

    const generated = generateTypeScriptProgram(result);
    assert.match(
        generated,
        /type ApiResponse<a> = \{ data: a; error\?: string; \};/,
    );
    assert.match(generated, /interface Result<a> extends ApiResponse<a>/);
    assert.match(generated, /enum Status \{ Ready = 1, Done = "done" \}/);
}

export function testTypeAnnotationsAreKeptAndGeneratedAsTypeScript() {
    const program = expectOk(
        parse(
            "function greet(name: string): string { return name; } const count: number = 1;",
        ),
    );
    const [greet, count] = program;

    if (greet.kind !== "FunctionDeclaration") {
        throw new Error("Expected function declaration");
    }
    assert.deepStrictEqual(greet.parameterTypeAnnotations, [
        { kind: "PrimitiveType", name: "string" },
    ]);
    assert.deepStrictEqual(greet.returnTypeAnnotation, {
        kind: "PrimitiveType",
        name: "string",
    });
    if (count.kind !== "ConstStatement") {
        throw new Error("Expected const declaration");
    }
    assert.deepStrictEqual(count.typeAnnotation, {
        kind: "PrimitiveType",
        name: "number",
    });

    const typescript = generateTypeScriptProgram(program);
    assert.match(typescript, /function greet\(name: string\): string/);
    assert.match(typescript, /const count: number = 1;/);

    const javascript = generateProgram(program);
    assert.doesNotMatch(javascript, /: string|: number/);
    assert.match(javascript, /function greet\(name\)/);
    assert.match(javascript, /const count = 1;/);
}

export function testStructuredTypesPreserveUnionsAndLiteralTypes() {
    const program = expectOk(
        parse('type Status = "ready" | "done"; type HttpCode = 200;'),
    );

    assert.deepStrictEqual(program[0], {
        kind: "TypeAliasDeclaration",
        jsDoc: [],
        name: "Status",
        typeParameters: [],
        type: {
            kind: "Union",
            types: [
                {
                    kind: "FixedType",
                    value: "ready",
                    source: '"ready"',
                },
                {
                    kind: "FixedType",
                    value: "done",
                    source: '"done"',
                },
            ],
        },
    });
    assert.deepStrictEqual(program[1], {
        kind: "TypeAliasDeclaration",
        jsDoc: [],
        name: "HttpCode",
        typeParameters: [],
        type: {
            kind: "FixedType",
            value: 200,
            source: "200",
        },
    });
    assert.match(
        generateTypeScriptProgram(program),
        /type Status = "ready" \| "done";/,
    );
    assert.match(generateTypeScriptProgram(program), /type HttpCode = 200;/);
}

export function testGenericTypesUseLowercaseAlphabeticNames() {
    const program = expectOk(
        parse(
            "type Pair<T extends string, U = number> = { first: T; second: U };",
        ),
    );

    assert.deepStrictEqual(program[0], {
        kind: "TypeAliasDeclaration",
        jsDoc: [],
        name: "Pair",
        typeParameters: [
            {
                kind: "GenericType",
                name: "a",
                constraint: { kind: "PrimitiveType", name: "string" },
            },
            {
                kind: "GenericType",
                name: "b",
                defaultType: { kind: "PrimitiveType", name: "number" },
            },
        ],
        type: {
            kind: "TypeRecord",
            properties: [
                {
                    name: "first",
                    type: { kind: "GenericType", name: "a" },
                    optional: false,
                    readonly: false,
                },
                {
                    name: "second",
                    type: { kind: "GenericType", name: "b" },
                    optional: false,
                    readonly: false,
                },
            ],
        },
    });
    assert.match(
        generateTypeScriptProgram(program),
        /type Pair<a extends string, b = number> = \{ first: a; second: b; \};/,
    );
}

export function testJavaScriptTypesAreInferredAndGeneratedAsTypeScript() {
    const program = expectOk(
        javascript.parseTypeScript(
            "let count = 1;\n/** @param {number} value */\nfunction double(value) { return value * 2; }\ncount + 1;",
            "input.js",
        ),
    );
    const [count, double, sum] = program;

    if (count.kind !== "LetStatement") {
        throw new Error("Expected let declaration");
    }
    assert.deepStrictEqual(count.inferredType, {
        kind: "PrimitiveType",
        name: "number",
    });
    if (double.kind !== "FunctionDeclaration") {
        throw new Error("Expected function declaration");
    }
    assert.deepStrictEqual(double.parameterInferredTypes, [
        { kind: "PrimitiveType", name: "number" },
    ]);
    assert.deepStrictEqual(double.returnInferredType, {
        kind: "PrimitiveType",
        name: "number",
    });
    assert.strictEqual(sum.kind, "AdditionExpression");
    assert.deepStrictEqual(sum.inferredType, {
        kind: "PrimitiveType",
        name: "number",
    });
    assert.match(
        generateTypeScriptProgram(program),
        /function double\(value: number\): number/,
    );
    assert.doesNotMatch(generateProgram(program), /: number/);
}

export function testTypeOnlyDeclarationsAreOmittedFromJavaScript() {
    const program = expectOk(
        parse(
            'export type Identifier = string; export interface RecordLike { id: Identifier; } enum State { Ready = "ready" }',
        ),
    );

    assert.match(
        generateTypeScriptProgram(program),
        /type Identifier = string/,
    );
    assert.match(generateTypeScriptProgram(program), /interface RecordLike/);
    assert.match(generateProgram(program), /State/);
    assert.doesNotMatch(generateProgram(program), /type Identifier|interface/);
    assert.doesNotMatch(generateProgram(program), /enum State/);
}

export function testArrowAnnotationsAndGenericClassTypesAreKept() {
    const program = expectOk(
        parse(
            "type BoxLike<T> = { value: T }; class Box<T> implements BoxLike<T> { value!: T; } const normalize: (value: string) => string = value => value;",
        ),
    );
    const typescript = generateTypeScriptProgram(program);
    assert.match(typescript, /class Box<a> implements BoxLike<a>/);
    assert.match(typescript, /const normalize: \(value: string\) => string/);
    assert.match(typescript, /value!: a;/);

    const javascript = generateProgram(program);
    assert.doesNotMatch(javascript, /type BoxLike|implements|: string|!: T/);
    assert.match(javascript, /function normalize\(value\)/);
}

export function testTsParseDecoratorsAndClassMembers() {
    const result = expectOk(
        parse(
            "@sealed class Service { @trace run(@inject value: string): void {} value!: string; }",
        ),
    );
    assert.deepStrictEqual(result, [
        {
            kind: "DecoratedDeclaration",
            jsDoc: [],
            decorators: ["@sealed"],
            declaration: {
                kind: "ClassDeclaration",
                jsDoc: [],
                name: "Service",
                superClass: null,
                body: [
                    {
                        kind: "TypeScriptClassMember",
                        jsDoc: [],
                        source: "@trace run(@inject value: string): void {}",
                    },
                    {
                        kind: "TypeScriptClassMember",
                        jsDoc: [],
                        source: "value!: string;",
                    },
                ],
            },
        },
    ]);
    assert.match(generateTypeScriptProgram(result), /@sealed\nclass Service/);
    assert.match(
        generateTypeScriptProgram(result),
        /@trace\s+run\(@inject value: string\): void/,
    );
}

export function testTsParseExportedTypeDeclarations() {
    assert.deepStrictEqual(parse("export interface User { id: string; }"), {
        kind: "Ok",
        value: [
            {
                kind: "ExportDeclarationStatement",
                jsDoc: [],
                declaration: {
                    kind: "InterfaceDeclaration",
                    jsDoc: [],
                    name: "User",
                    typeParameters: [],
                    extends: [],
                    members: [
                        {
                            name: "id",
                            type: { kind: "PrimitiveType", name: "string" },
                            optional: false,
                            readonly: false,
                        },
                    ],
                },
            },
        ],
    });
}

export function testTsConversionErrorIncludesSourceLocation() {
    const error = expectErr(
        parse("const value = 1;\nnamespace Unsupported {}"),
    );
    assert.match(error, /I could not convert this TypeScript/);
    assert.match(error, /At line 2, column 1:/);
    assert.match(error, /\^/);
}

export async function testGeneratorFunctionsAndYieldRoundTrip() {
    const cases = [
        `function* values() {
            yield 1;
            yield;
            yield* [2, 3];
            return 4;
        }
        JSON.stringify([...values()]);`,
        `const values = function* () { yield 4; yield 5; };
        JSON.stringify([...values()]);`,
        `const values = { *items() { yield 6; } };
        JSON.stringify([...values.items()]);`,
        `class Values { *items() { yield 7; } }
        JSON.stringify([...new Values().items()]);`,
    ];
    const expectedValues = ["[1,null,2,3]", "[4,5]", "[6]", "[7]"];

    for (const [index, source] of cases.entries()) {
        const program = expectOk(parse(source));
        const generated = generateProgram(program);
        assert.strictEqual(runInNewContext(generated), expectedValues[index]);
        expectOk(parse(generated));
    }

    const asyncGeneratorSource = `async function* values() {
        yield 8;
        yield* [9, 10];
    }
    async function collect() {
        const result = [];
        for await (const value of values()) result.push(value);
        return result.join(",");
    }
    collect();`;
    const asyncGenerator = generateProgram(
        expectOk(parse(asyncGeneratorSource)),
    );
    assert.strictEqual(await runInNewContext(asyncGenerator), "8,9,10");
    expectOk(parse(asyncGenerator));
}

export function testTsOptionalChainingPreservesOptionalPropertyAccess() {
    assert.deepStrictEqual(expectOk(parseExpression("selected?.value")), {
        kind: "ObjectPropertyExpression",
        object: { kind: "NameLookupExpression", name: "selected" },
        property: { kind: "NameLookupExpression", name: "value" },
        optional: true,
    });
}

export function testTsLanguageApiParsesTypeScript() {
    const program = expectOk(
        javascript.parse(
            "interface User { id: string; } const user: User = source!;",
        ),
    );
    assert.deepStrictEqual(program[0], {
        kind: "InterfaceDeclaration",
        jsDoc: [],
        name: "User",
        typeParameters: [],
        extends: [],
        members: [
            {
                name: "id",
                type: { kind: "PrimitiveType", name: "string" },
                optional: false,
                readonly: false,
            },
        ],
    });
    assert.deepStrictEqual(program[1], {
        kind: "ConstStatement",
        jsDoc: [],
        name: "user",
        typeAnnotation: {
            kind: "TypeReference",
            name: "User",
            typeArguments: [],
        },
        value: {
            kind: "NameLookupExpression",
            name: "source",
            typeScriptTypes: [{ kind: "nonNull" }],
        },
    });
    assert.match(javascript.generateTypeScript(program), /interface User/);
}

export function testTsAssertionExpressionsAreKept() {
    assert.deepStrictEqual(expectOk(parseExpression("value! as string")), {
        kind: "NameLookupExpression",
        name: "value",
        typeScriptTypes: [
            { kind: "nonNull" },
            {
                kind: "as",
                type: { kind: "PrimitiveType", name: "string" },
            },
        ],
    });
    assert.deepStrictEqual(expectOk(parseExpression("<string>value")), {
        kind: "NameLookupExpression",
        name: "value",
        typeScriptTypes: [
            {
                kind: "assertion",
                type: { kind: "PrimitiveType", name: "string" },
            },
        ],
    });
}

export function testTsDefaultExportedClassAndFunction() {
    assert.deepStrictEqual(parse("export default class Service {}"), {
        kind: "Ok",
        value: [
            {
                kind: "ExportDefaultStatement",
                jsDoc: [],
                value: {
                    kind: "ClassDeclaration",
                    jsDoc: [],
                    name: "Service",
                    superClass: null,
                    body: [],
                },
            },
        ],
    });
    assert.deepStrictEqual(parse("export default function() {}"), {
        kind: "Ok",
        value: [
            {
                kind: "ExportDefaultStatement",
                jsDoc: [],
                value: {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    isAsync: false,
                    name: "default",
                    parameters: [],
                    body: [],
                },
            },
        ],
    });
}

export function testTsTypeOnlyImportsAreErased() {
    assert.deepStrictEqual(
        parse('import type { User } from "./types"; const value = 1;'),
        {
            kind: "Ok",
            value: [
                {
                    kind: "ConstStatement",
                    jsDoc: [],
                    name: "value",
                    value: { kind: "NumberExpression", value: 1 },
                },
            ],
        },
    );
}

export function testTsxParserUsesFilenameGrammar() {
    const result = expectOk(
        javascript.parseTypeScript(
            "const identity = <T,>(value: T): T => value;",
            "identity.tsx",
        ),
    );
    assert.deepStrictEqual(result, [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            isAsync: false,
            name: "identity",
            parameters: ["value"],
            parameterTypeAnnotations: [{ kind: "GenericType", name: "a" }],
            returnTypeAnnotation: { kind: "GenericType", name: "a" },
            typeParameters: [{ kind: "GenericType", name: "a" }],
            body: [
                {
                    kind: "LetStatement",
                    jsDoc: [],
                    name: "result",
                    value: { kind: "NameLookupExpression", name: "value" },
                },
            ],
        },
    ]);
    assert.match(
        javascript.generateTypeScript(result),
        /function identity<a>\(value: a\): a/,
    );
}
