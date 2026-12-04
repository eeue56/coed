import * as assert from "assert";
import { filterAsts as filterAstsWithResults } from "../../../langs/javascript/filter.ts";
import {
    isAst,
    type Ast,
    type Expression,
    type JsNode,
} from "../../../langs/javascript/types.ts";
import type { FilterRule } from "../../../langs/types.ts";

const one: Expression = { kind: "NumberExpression", value: 1 };
const two: Expression = { kind: "NumberExpression", value: 2 };
const threes: Expression = { kind: "NumberExpression", value: 333 };

const keepNonLetNodes: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode): boolean => {
        return node.kind !== "LetStatement";
    },
    reason: "Only let statements not allowed",
};

const removeFunctionAndForLoop: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode) => {
        return (
            node.kind !== "FunctionDeclaration" &&
            node.kind !== "ClassicForLoop" &&
            node.kind !== "ForInOfLoop"
        );
    },
    reason: "FunctionDeclaration and ForLoop nodes are not allowed",
};

const keepAllNodes: FilterRule<JsNode> = {
    shouldKeep: () => true,
    reason: "Keep all nodes",
};

const removeOnes: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode) => {
        if (node.kind === "NumberExpression" && node.value === 1) {
            return false;
        }
        return true;
    },
    reason: "NumberExpression with value 1 is not allowed",
};

const replaceOnesWithThrees: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode) => {
        if (node.kind === "NumberExpression" && node.value === 1) {
            return false;
        }
        return true;
    },
    replacer: () => {
        return { kind: "NumberExpression", value: 333 };
    },
    reason: "NumberExpression with value 1 is not allowed",
};

const replaceReturnWithReturnZero: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode) => {
        if (node.kind === "ReturnStatement" && node.value === null) {
            return false;
        }
        return true;
    },
    replacer: () => {
        return {
            kind: "ReturnStatement",
            value: { kind: "NumberExpression", value: 0 },
        };
    },
    reason: "No bare returns",
};

const removeNameLookups: FilterRule<JsNode> = {
    shouldKeep: (node: JsNode) => {
        if (node.kind === "NameLookupExpression") {
            return false;
        }
        return true;
    },
    reason: "No name lookups",
};

function filterAsts(ast: Ast[], filterRules: FilterRule<JsNode>[]): Ast[] {
    return filterAstsWithResults(ast, filterRules).value.filter(isAst);
}

export function testFilterAstsRemovesTopLevelNodes() {
    const input: Ast[] = [
        { kind: "LetStatement", jsDoc: [], name: "a", value: one },
        { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepNonLetNodes]), [
        { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
    ]);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        { kind: "LetStatement", jsDoc: [], name: "a", value: threes },
        { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
    ]);
}

export function testFilterAstsRemovesSubNodes() {
    const input: Ast[] = [
        {
            kind: "LetStatement",
            jsDoc: [],
            name: "a",
            value: { kind: "AdditionExpression", left: one, right: two },
        },
        {
            kind: "ConstStatement",
            jsDoc: [],
            name: "b",
            value: { kind: "AdditionExpression", left: one, right: two },
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [removeOnes]), []);
    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "LetStatement",
            jsDoc: [],
            name: "a",
            value: { kind: "AdditionExpression", left: threes, right: two },
        },
        {
            kind: "ConstStatement",
            jsDoc: [],
            name: "b",
            value: { kind: "AdditionExpression", left: threes, right: two },
        },
    ]);
}

export function testFilterAstsFiltersForLoopBodyRecursively() {
    const input: Ast[] = [
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: one },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 10 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "LetStatement", jsDoc: [], name: "x", value: one },
                { kind: "ConstStatement", jsDoc: [], name: "y", value: two },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepAllNodes]), [
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: one },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 10 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "LetStatement", jsDoc: [], name: "x", value: one },
                { kind: "ConstStatement", jsDoc: [], name: "y", value: two },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [keepNonLetNodes]), []);
    assert.deepStrictEqual(filterAsts(input, [removeOnes]), []);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: threes },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 10 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "LetStatement", jsDoc: [], name: "x", value: threes },
                { kind: "ConstStatement", jsDoc: [], name: "y", value: two },
            ],
        },
    ]);
}

export function testFilterAstsFiltersFunctionAndIfBranchesRecursively() {
    const input: Ast[] = [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "main",
            isAsync: false,
            parameters: [],
            body: [
                {
                    kind: "IfStatement",
                    condition: { kind: "NameLookupExpression", name: "ok" },
                    thenBranch: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "a",
                            value: one,
                        },
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "b",
                            value: two,
                        },
                    ],
                    elseBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "c",
                            value: one,
                        },
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "d",
                            value: two,
                        },
                    ],
                },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepNonLetNodes]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "main",
            isAsync: false,
            parameters: [],
            body: [
                {
                    kind: "IfStatement",
                    condition: { kind: "NameLookupExpression", name: "ok" },
                    thenBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "b",
                            value: two,
                        },
                    ],
                    elseBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "c",
                            value: one,
                        },
                    ],
                },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [removeOnes]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "main",
            isAsync: false,
            parameters: [],
            body: [
                {
                    kind: "IfStatement",
                    condition: { kind: "NameLookupExpression", name: "ok" },
                    thenBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "b",
                            value: two,
                        },
                    ],
                    elseBranch: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "d",
                            value: two,
                        },
                    ],
                },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [removeNameLookups]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "main",
            isAsync: false,
            parameters: [],
            body: [],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "main",
            isAsync: false,
            parameters: [],
            body: [
                {
                    kind: "IfStatement",
                    condition: { kind: "NameLookupExpression", name: "ok" },
                    thenBranch: [
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "a",
                            value: threes,
                        },
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "b",
                            value: two,
                        },
                    ],
                    elseBranch: [
                        {
                            kind: "ConstStatement",
                            jsDoc: [],
                            name: "c",
                            value: threes,
                        },
                        {
                            kind: "LetStatement",
                            jsDoc: [],
                            name: "d",
                            value: two,
                        },
                    ],
                },
            ],
        },
    ]);
}

export function testFilterAstsHandlesIfStatementWithoutElseBranch() {
    const input: Ast[] = [
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: true },
            thenBranch: [
                { kind: "LetStatement", jsDoc: [], name: "a", value: one },
                { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepNonLetNodes]), [
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: true },
            thenBranch: [
                { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [removeOnes]), [
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: true },
            thenBranch: [
                { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: true },
            thenBranch: [
                { kind: "LetStatement", jsDoc: [], name: "a", value: threes },
                { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
            ],
        },
    ]);
}

export function testFilterAstsCanRemoveContainerNodes() {
    const input: Ast[] = [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "outer",
            isAsync: false,
            parameters: [],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "x", value: one },
            ],
        },
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: one },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 2 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "y", value: two },
            ],
        },
        { kind: "ConstStatement", jsDoc: [], name: "z", value: one },
    ];

    const actual = filterAsts(input, [removeFunctionAndForLoop]);

    assert.deepStrictEqual(actual, [
        { kind: "ConstStatement", jsDoc: [], name: "z", value: one },
    ]);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "outer",
            isAsync: false,
            parameters: [],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "x", value: threes },
            ],
        },
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: threes },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 2 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "y", value: two },
            ],
        },
        { kind: "ConstStatement", jsDoc: [], name: "z", value: threes },
    ]);
}

export function testFilterAstsKeepsAllAstTypesWhenPredicateAlwaysTrue() {
    const input: Ast[] = [
        { kind: "LetStatement", jsDoc: [], name: "a", value: one },
        { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: false },
            thenBranch: [
                { kind: "ConstStatement", jsDoc: [], name: "c", value: one },
            ],
        },
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: one },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 3 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "d", value: two },
            ],
        },
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: one },
            ],
        },
    ];

    const expected: Ast[] = [
        { kind: "LetStatement", jsDoc: [], name: "a", value: one },
        { kind: "ConstStatement", jsDoc: [], name: "b", value: two },
        {
            kind: "IfStatement",
            condition: { kind: "BooleanExpression", value: false },
            thenBranch: [
                { kind: "ConstStatement", jsDoc: [], name: "c", value: one },
            ],
        },
        {
            kind: "ClassicForLoop",
            init: { kind: "LetStatement", jsDoc: [], name: "i", value: one },
            condition: {
                kind: "LessThanExpression",
                left: { kind: "NameLookupExpression", name: "i" },
                right: { kind: "NumberExpression", value: 3 },
            },
            increment: { kind: "IncrementExpression", variable: "i" },
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "d", value: two },
            ],
        },
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: one },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepAllNodes]), expected);
}

export function testFilterAstsKeepsClassWithoutSuperClass() {
    const input: Ast[] = [
        {
            kind: "ClassDeclaration",
            jsDoc: [],
            name: "Counter",
            superClass: null,
            body: [
                {
                    kind: "FunctionDeclaration",
                    jsDoc: [],
                    name: "increment",
                    isAsync: false,
                    parameters: [],
                    body: [{ kind: "ReturnStatement", value: one }],
                },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepAllNodes]), input);
}

export function testFilterReturnWithValue() {
    const input: Ast[] = [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: one },
                {
                    kind: "ReturnStatement",
                    value: { kind: "NameLookupExpression", name: "e" },
                },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepAllNodes]), input);
    assert.deepStrictEqual(filterAsts(input, [removeOnes]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                {
                    kind: "ReturnStatement",
                    value: { kind: "NameLookupExpression", name: "e" },
                },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [removeNameLookups]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: one },
            ],
        },
    ]);

    assert.deepStrictEqual(filterAsts(input, [replaceOnesWithThrees]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: threes },
                {
                    kind: "ReturnStatement",
                    value: { kind: "NameLookupExpression", name: "e" },
                },
            ],
        },
    ]);
}

export function testFilterBareReturn() {
    const input: Ast[] = [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                { kind: "ConstStatement", jsDoc: [], name: "e", value: one },
                {
                    kind: "ReturnStatement",
                    value: null,
                },
            ],
        },
    ];

    assert.deepStrictEqual(filterAsts(input, [keepAllNodes]), input);
    assert.deepStrictEqual(filterAsts(input, [removeOnes]), [
        {
            kind: "FunctionDeclaration",
            jsDoc: [],
            name: "f",
            isAsync: false,
            parameters: ["x"],
            body: [
                {
                    kind: "ReturnStatement",
                    value: null,
                },
            ],
        },
    ]);

    assert.deepStrictEqual(
        filterAsts(input, [replaceOnesWithThrees, replaceReturnWithReturnZero]),
        [
            {
                kind: "FunctionDeclaration",
                jsDoc: [],
                name: "f",
                isAsync: false,
                parameters: ["x"],
                body: [
                    {
                        kind: "ConstStatement",
                        jsDoc: [],
                        name: "e",
                        value: threes,
                    },
                    {
                        kind: "ReturnStatement",
                        value: { kind: "NumberExpression", value: 0 },
                    },
                ],
            },
        ],
    );

    /** make sure replaces work in both orders when they don't conflict */
    assert.deepStrictEqual(
        filterAsts(input, [replaceReturnWithReturnZero, replaceOnesWithThrees]),
        [
            {
                kind: "FunctionDeclaration",
                jsDoc: [],
                name: "f",
                isAsync: false,
                parameters: ["x"],
                body: [
                    {
                        kind: "ConstStatement",
                        jsDoc: [],
                        name: "e",
                        value: threes,
                    },
                    {
                        kind: "ReturnStatement",
                        value: { kind: "NumberExpression", value: 0 },
                    },
                ],
            },
        ],
    );
}
