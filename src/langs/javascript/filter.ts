import { returnReplacerOrEmptyList } from "../helpers.ts";
import {
    type FilterError,
    type FilterResult,
    type FilterRule,
} from "../types.ts";
import {
    isAst,
    isDeclaration,
    isExpression,
    isForArrayHole,
    isForDestructuringPattern,
    type Ast,
    type ClassDeclaration,
    type ClassExpression,
    type ClassicForLoop,
    type ClassicForLoopInit,
    type Expression,
    type ForArrayPattern,
    type ForDestructuringElement,
    type ForDestructuringPattern,
    type ForDestructuringProperty,
    type ForDestructuringTarget,
    type ForInOfLoop,
    type ForObjectPattern,
    type IfStatement,
    type JsNode,
    type LetListStatement,
    type Program,
} from "./types.ts";

function filterClass(
    node: ClassDeclaration | ClassExpression,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    const superClass = node.superClass
        ? filterExpression(node.superClass, filterRules)
        : { value: [], errors: [] };
    const body = filterAsts(node.body, filterRules);
    const errors = [...superClass.errors, ...body.errors];
    if (!body.value.every(isAst)) return { value: [], errors };

    let filteredSuperClass: Expression | null = null;
    if (node.superClass) {
        if (!isExpression(superClass.value[0])) return { value: [], errors };
        filteredSuperClass = superClass.value[0];
    }

    return {
        value: [{ ...node, superClass: filteredSuperClass, body: body.value }],
        errors,
    };
}

function filterVariableDeclarationList(
    ast: LetListStatement,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    if (!ast.initializers) return { value: [ast], errors: [] };

    const initializers: NonNullable<LetListStatement["initializers"]> = [];
    const errors: FilterError<JsNode>[] = [];

    for (const initializer of ast.initializers) {
        if (!initializer.value) {
            initializers.push(initializer);
            continue;
        }

        const filtered = filterExpression(initializer.value, filterRules);
        errors.push(...filtered.errors);
        if (filtered.value.length === 0 || !isExpression(filtered.value[0])) {
            return { value: [], errors };
        }

        initializers.push({ value: filtered.value[0] });
    }

    return { value: [{ ...ast, initializers }], errors };
}

function filterClassicForInit(
    init: ClassicForLoop["init"],
    filterRules: FilterRule<JsNode>[],
): {
    value: ClassicForLoop["init"] | null;
    errors: FilterError<JsNode>[];
} {
    if (!init) return { value: null, errors: [] };
    if (init.kind === "ForLoopInit") {
        return filterForLoopInit(init, filterRules);
    }

    if (isExpression(init)) {
        const filtered = filterExpression(init, filterRules);
        const value = filtered.value[0];
        return {
            value: isExpression(value) ? value : null,
            errors: filtered.errors,
        };
    }

    const filtered = filterAst(init, filterRules);
    if (filtered.value.length === 0) {
        return { value: null, errors: filtered.errors };
    }

    const declaration = filtered.value[0];
    if (
        declaration.kind !== "LetStatement" &&
        declaration.kind !== "ConstStatement"
    ) {
        return { value: null, errors: filtered.errors };
    }

    return { value: declaration, errors: filtered.errors };
}

function filterForLoopInit(
    init: ClassicForLoopInit,
    filterRules: FilterRule<JsNode>[],
): {
    value: ClassicForLoopInit | null;
    errors: FilterError<JsNode>[];
} {
    const declarations: ClassicForLoopInit["declarations"] = [];
    const errors: FilterError<JsNode>[] = [];

    for (const declaration of init.declarations) {
        if (!declaration.value) {
            declarations.push(declaration);
            continue;
        }

        const filtered = filterExpression(declaration.value, filterRules);
        errors.push(...filtered.errors);
        if (filtered.value.length === 0) {
            return { value: null, errors };
        }

        const value = filtered.value[0];
        if (!isExpression(value)) {
            return { value: null, errors };
        }

        declarations.push({ ...declaration, value });
    }

    return { value: { ...init, declarations }, errors };
}

function filterClassicForLoop(
    ast: ClassicForLoop,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    const init = filterClassicForInit(ast.init, filterRules);
    const condition = ast.condition
        ? filterExpression(ast.condition, filterRules)
        : { value: [], errors: [] };
    const increment = ast.increment
        ? filterExpression(ast.increment, filterRules)
        : { value: [], errors: [] };
    const body = filterAsts(ast.body, filterRules);
    const errors = [
        ...init.errors,
        ...condition.errors,
        ...increment.errors,
        ...body.errors,
    ];

    const conditionValue = condition.value[0];
    const incrementValue = increment.value[0];
    if (
        (ast.init !== null && !init.value) ||
        (ast.condition !== null && !isExpression(conditionValue)) ||
        (ast.increment !== null && !isExpression(incrementValue)) ||
        !body.value.every(isAst)
    ) {
        return { value: [], errors };
    }

    return {
        value: [
            {
                ...ast,
                init: init.value,
                condition: isExpression(conditionValue) ? conditionValue : null,
                increment: isExpression(incrementValue) ? incrementValue : null,
                body: body.value,
            },
        ],
        errors,
    };
}

function filterForInOfInitializer(
    init: ForInOfLoop["init"],
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForInOfLoop["init"] | null, JsNode> {
    if (!("declarationKind" in init)) {
        return filterForDestructuringTarget(init, false, filterRules);
    }
    if (!("pattern" in init)) return { value: init, errors: [] };

    const pattern = filterForDestructuringPattern(
        init.pattern,
        true,
        filterRules,
    );
    if (!pattern.value) return { value: null, errors: pattern.errors };
    return {
        value: { ...init, pattern: pattern.value },
        errors: pattern.errors,
    };
}

function filterForDestructuringTarget(
    target: ForDestructuringTarget,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForDestructuringTarget | null, JsNode> {
    if (isForDestructuringPattern(target)) {
        return filterForDestructuringPattern(
            target,
            isDeclaration,
            filterRules,
        );
    }
    if (isDeclaration) return { value: target, errors: [] };

    const filtered = filterExpression(target, filterRules);
    if (filtered.value.length === 0) {
        return { value: null, errors: filtered.errors };
    }

    const replacement = filtered.value[0];
    if (
        replacement.kind !== "NameLookupExpression" &&
        replacement.kind !== "ObjectPropertyExpression" &&
        replacement.kind !== "ArrayAccessExpression"
    ) {
        return { value: null, errors: filtered.errors };
    }

    return { value: replacement, errors: filtered.errors };
}

function filterForDestructuringElement(
    element: ForDestructuringElement,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForDestructuringElement | null, JsNode> {
    const target = filterForDestructuringTarget(
        element.target,
        isDeclaration,
        filterRules,
    );
    const errors = [...target.errors];
    let defaultValue = element.defaultValue;
    if (defaultValue) {
        const filtered = filterExpression(defaultValue, filterRules);
        errors.push(...filtered.errors);
        if (filtered.value.length === 0 || !isExpression(filtered.value[0])) {
            return { value: null, errors };
        }
        defaultValue = filtered.value[0];
    }
    if (!target.value) return { value: null, errors };
    const filteredElement = { ...element, target: target.value };
    if (defaultValue) filteredElement.defaultValue = defaultValue;
    return { value: filteredElement, errors };
}

function filterForArrayDestructuringPattern(
    pattern: ForArrayPattern,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForArrayPattern | null, JsNode> {
    const errors: FilterError<JsNode>[] = [];
    const elements: ForArrayPattern["elements"] = [];
    for (const element of pattern.elements) {
        if (isForArrayHole(element)) {
            elements.push(element);
            continue;
        }
        const filtered = filterForDestructuringElement(
            element,
            isDeclaration,
            filterRules,
        );
        errors.push(...filtered.errors);
        if (!filtered.value) return { value: null, errors };
        elements.push(filtered.value);
    }
    return { value: { ...pattern, elements }, errors };
}

function filterForDestructuringProperty(
    property: ForDestructuringProperty,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForDestructuringProperty | null, JsNode> {
    const errors: FilterError<JsNode>[] = [];
    let key = property.key;
    if (key !== null && typeof key !== "string") {
        const filteredKey = filterExpression(key, filterRules);
        errors.push(...filteredKey.errors);
        if (
            filteredKey.value.length === 0 ||
            !isExpression(filteredKey.value[0])
        ) {
            return { value: null, errors };
        }
        key = filteredKey.value[0];
    }

    const element = filterForDestructuringElement(
        property.element,
        isDeclaration,
        filterRules,
    );
    errors.push(...element.errors);
    if (!element.value) return { value: null, errors };
    return { value: { key, element: element.value }, errors };
}

function filterForObjectDestructuringPattern(
    pattern: ForObjectPattern,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForObjectPattern | null, JsNode> {
    const errors: FilterError<JsNode>[] = [];
    const properties: ForDestructuringProperty[] = [];
    for (const property of pattern.properties) {
        const filtered = filterForDestructuringProperty(
            property,
            isDeclaration,
            filterRules,
        );
        errors.push(...filtered.errors);
        if (!filtered.value) return { value: null, errors };
        properties.push(filtered.value);
    }
    return { value: { ...pattern, properties }, errors };
}

function filterForDestructuringPattern(
    pattern: ForDestructuringPattern,
    isDeclaration: boolean,
    filterRules: FilterRule<JsNode>[],
): FilterResult<ForDestructuringPattern | null, JsNode> {
    if (pattern.kind === "ForArrayPattern") {
        return filterForArrayDestructuringPattern(
            pattern,
            isDeclaration,
            filterRules,
        );
    }

    return filterForObjectDestructuringPattern(
        pattern,
        isDeclaration,
        filterRules,
    );
}

function filterForInOfLoop(
    ast: ForInOfLoop,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    const init = filterForInOfInitializer(ast.init, filterRules);
    const iterable = filterExpression(ast.iterable, filterRules);
    const body = filterAsts(ast.body, filterRules);
    const errors = [...init.errors, ...iterable.errors, ...body.errors];

    if (!init.value || iterable.value.length === 0) {
        return { value: [], errors };
    }
    if (!isExpression(iterable.value[0]) || !body.value.every(isAst)) {
        return { value: [], errors };
    }

    const filteredLoop: ForInOfLoop = {
        ...ast,
        init: init.value,
        iterable: iterable.value[0],
        body: body.value,
    };
    return { value: [filteredLoop], errors };
}

/**
 *
 * @param ast ast to filter
 * @param filterRules rules to use
 * @returns the ast if it should be kept, otherwise the reason why it was removed
 */
function filterAst(
    ast: Ast,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    for (const filterRule of filterRules) {
        if (!filterRule.shouldKeep(ast)) {
            return returnReplacerOrEmptyList<Ast>(
                filterRule as FilterRule<Ast>,
                ast,
            );
        }
    }

    switch (ast.kind) {
        case "ConstStatement": {
            const expression = filterExpression(ast.value, filterRules);
            if (
                expression.value.length === 0 ||
                !isExpression(expression.value[0])
            ) {
                return { value: [], errors: expression.errors };
            }
            return {
                value: [{ ...ast, value: expression.value[0] }],
                errors: expression.errors,
            };
        }
        case "ForInOfLoop":
            return filterForInOfLoop(ast, filterRules);
        case "ClassicForLoop":
            return filterClassicForLoop(ast, filterRules);
        case "DoWhileLoop": {
            const condition = filterExpression(ast.condition, filterRules);
            const body = filterAsts(ast.body, filterRules);

            const errors = [...condition.errors, ...body.errors];

            if (
                condition.value.length !== 1 ||
                !isExpression(condition.value[0])
            ) {
                return { value: [], errors };
            }

            if (!body.value.every(isAst)) {
                return { value: [], errors };
            }

            return {
                value: [
                    {
                        ...ast,
                        condition: condition.value[0],
                        body: body.value,
                    },
                ],
                errors,
            };
        }
        case "BlockStatement":
        case "FunctionDeclaration": {
            const body = filterAsts(ast.body, filterRules);

            if (!body.value.every(isAst)) {
                return { value: [], errors: body.errors };
            }

            return {
                value: [{ ...ast, body: body.value }],
                errors: body.errors,
            };
        }
        case "ClassDeclaration": {
            return filterClass(ast, filterRules);
        }
        case "IfStatement": {
            const condition = filterExpression(ast.condition, filterRules);
            const thenBranch = filterAsts(ast.thenBranch, filterRules);
            const elseIf = ast.elseIf
                ? filterAst(ast.elseIf, filterRules)
                : undefined;
            const elseBranch = ast.elseBranch
                ? filterAsts(ast.elseBranch, filterRules)
                : undefined;

            const errors = [
                ...condition.errors,
                ...thenBranch.errors,
                ...(elseIf?.errors || []),
                ...(elseBranch?.errors || []),
            ];

            if (condition.value.length !== 1) {
                return { value: [], errors };
            }

            let filteredElseIf: IfStatement | undefined = undefined;
            if (elseIf) {
                if (elseIf.value.length !== 1) {
                    return { value: [], errors };
                }

                const candidateElseIf = elseIf.value[0];
                if (candidateElseIf.kind !== "IfStatement") {
                    return { value: [], errors };
                }

                filteredElseIf = candidateElseIf;
            }

            if (!isExpression(condition.value[0])) {
                return { value: [], errors };
            }

            if (!thenBranch.value.every(isAst)) {
                return { value: [], errors };
            }

            const ifs: IfStatement = {
                ...ast,
                condition: condition.value[0],
                thenBranch: thenBranch.value,
            };

            if (typeof filteredElseIf !== "undefined") {
                ifs.elseIf = filteredElseIf;
            }

            if (typeof elseBranch !== "undefined") {
                if (!elseBranch.value.every(isAst)) {
                    return { value: [], errors };
                }
                ifs.elseBranch = elseBranch.value;
            }

            return {
                value: [ifs],
                errors,
            };
        }
        case "LetStatement": {
            const expression = filterExpression(ast.value, filterRules);
            if (
                expression.value.length === 0 ||
                !isExpression(expression.value[0])
            ) {
                return { value: [], errors: expression.errors };
            }

            return {
                value: [{ ...ast, value: expression.value[0] }],
                errors: expression.errors,
            };
        }
        case "LetListStatement": {
            return filterVariableDeclarationList(ast, filterRules);
        }
        case "ReturnStatement": {
            if (ast.value === null) {
                return { value: [ast], errors: [] };
            }

            const expression = filterExpression(ast.value, filterRules);
            if (
                expression.value.length === 0 ||
                !isExpression(expression.value[0])
            ) {
                return { value: [], errors: expression.errors };
            }

            return {
                value: [{ ...ast, value: expression.value[0] }],
                errors: expression.errors,
            };
        }
        case "ContinueStatement": {
            return { value: [ast], errors: [] };
        }
        case "BreakStatement": {
            return { value: [ast], errors: [] };
        }
        case "ThrowStatement": {
            const thrown = filterExpression(ast.value, filterRules);
            if (thrown.value.length === 0 || !isExpression(thrown.value[0])) {
                return { value: [], errors: thrown.errors };
            }

            return {
                value: [{ ...ast, value: thrown.value[0] }],
                errors: thrown.errors,
            };
        }
        case "TryCatchStatement": {
            const tryBlock = filterAsts(ast.tryBlock, filterRules);
            const catchBlock = filterAsts(ast.catchBlock, filterRules);

            if (
                !tryBlock.value.every(isAst) ||
                !catchBlock.value.every(isAst)
            ) {
                return {
                    value: [],
                    errors: [...tryBlock.errors, ...catchBlock.errors],
                };
            }

            return {
                value: [
                    {
                        ...ast,
                        tryBlock: tryBlock.value,
                        catchBlock: catchBlock.value,
                    },
                ],
                errors: [...tryBlock.errors, ...catchBlock.errors],
            };
        }
        case "TryFinallyStatement": {
            const tryBlock = filterAsts(ast.tryBlock, filterRules);
            const catchBlock = ast.catchBlock
                ? filterAsts(ast.catchBlock, filterRules)
                : null;
            const finallyBlock = filterAsts(ast.finallyBlock, filterRules);

            if (
                !tryBlock.value.every(isAst) ||
                !finallyBlock.value.every(isAst)
            ) {
                return {
                    value: [],
                    errors: [
                        ...tryBlock.errors,
                        ...(catchBlock ? catchBlock.errors : []),
                        ...finallyBlock.errors,
                    ],
                };
            }

            let catchValue: Ast[] | null = null;
            if (catchBlock) {
                if (!catchBlock.value.every(isAst)) {
                    return {
                        value: [],
                        errors: [
                            ...tryBlock.errors,
                            ...catchBlock.errors,
                            ...finallyBlock.errors,
                        ],
                    };
                }
                catchValue = catchBlock.value;
            }

            return {
                value: [
                    {
                        ...ast,
                        tryBlock: tryBlock.value,
                        catchBlock: catchValue,
                        finallyBlock: finallyBlock.value,
                    },
                ],
                errors: [
                    ...tryBlock.errors,
                    ...(catchBlock ? catchBlock.errors : []),
                    ...finallyBlock.errors,
                ],
            };
        }
        case "ImportStatement":
        case "ImportNamespaceStatement": {
            return { value: [ast], errors: [] };
        }
        case "InterfaceDeclaration":
        case "TypeAliasDeclaration":
        case "EnumDeclaration":
        case "TypeScriptClassMember": {
            return { value: [ast], errors: [] };
        }
        case "DecoratedDeclaration": {
            const declaration = filterAst(ast.declaration, filterRules);
            if (declaration.value.length !== 1) {
                return { value: [], errors: declaration.errors };
            }

            if (isAst(declaration.value[0])) {
                return {
                    value: [{ ...ast, declaration: declaration.value[0] }],
                    errors: declaration.errors,
                };
            }
            return { value: [], errors: declaration.errors };
        }
        case "ExportNamedStatement":
        case "ExportFromStatement": {
            return { value: [ast], errors: [] };
        }
        case "ExportDeclarationStatement": {
            const declaration = filterAst(ast.declaration, filterRules);
            if (declaration.value.length !== 1) {
                return { value: [], errors: declaration.errors };
            }

            const node = declaration.value[0];

            if (!isDeclaration(node)) {
                return { value: [], errors: declaration.errors };
            }

            return {
                value: [{ ...ast, declaration: node }],
                errors: declaration.errors,
            };
        }
        case "ExportDefaultStatement": {
            if (isExpression(ast.value)) {
                const value = filterExpression(ast.value, filterRules);
                if (value.value.length !== 1 || !isExpression(value.value[0])) {
                    return { value: [], errors: value.errors };
                }

                return {
                    value: [{ ...ast, value: value.value[0] }],
                    errors: value.errors,
                };
            }

            const declaration = filterAst(ast.value, filterRules);
            if (
                declaration.value.length !== 1 ||
                (declaration.value[0].kind !== "FunctionDeclaration" &&
                    declaration.value[0].kind !== "ClassDeclaration")
            ) {
                return { value: [], errors: declaration.errors };
            }

            return {
                value: [{ ...ast, value: declaration.value[0] }],
                errors: declaration.errors,
            };
        }
        case "LineTerminatedExpression": {
            const values: JsNode[] = [];
            const errors: FilterError<JsNode>[] = [];

            for (const expression of ast.expressions) {
                const result = filterExpression(expression, filterRules);
                values.push(...result.value);
                errors.push(...result.errors);
            }

            if (!values.every(isExpression)) {
                return { value: [], errors };
            }

            return {
                value: [
                    { kind: "LineTerminatedExpression", expressions: values },
                ],
                errors,
            };
        }
    }
}

/**
 * failing branches will be completely removed
 */
export function filterAsts(
    ast: Ast[],
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    const toReturn: JsNode[] = [];
    const errors: FilterError<JsNode>[] = [];

    for (const node of ast) {
        const filtered = filterAst(node, filterRules);

        toReturn.push(...filtered.value);
        errors.push(...filtered.errors);
    }
    return { value: toReturn, errors };
}

/**
 * any child branch or leaf that fails `shouldKeep` will cause the entire branch to be removed
 */
export function filterExpression(
    expression: Expression,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    for (const rule of filterRules) {
        if (!rule.shouldKeep(expression)) {
            return returnReplacerOrEmptyList<Expression>(
                rule as FilterRule<Expression>,
                expression,
            );
        }
    }

    switch (expression.kind) {
        case "NumberExpression": {
            return { value: [expression], errors: [] };
        }
        case "StringExpression": {
            return { value: [expression], errors: [] };
        }
        case "ArrayExpression": {
            const elements: JsNode[] = [];
            const errors: FilterError<JsNode>[] = [];

            for (const element of expression.elements) {
                const filtered = filterExpression(element, filterRules);
                elements.push(...filtered.value);
                errors.push(...filtered.errors);
            }

            if (!elements.every(isExpression)) {
                return { value: [], errors };
            }

            return { value: [{ ...expression, elements }], errors };
        }
        case "ObjectExpression": {
            const properties: [string, Expression][] = [];
            const errors: FilterError<JsNode>[] = [];

            Object.entries(expression.properties).forEach(([key, value]) => {
                const filtered = filterExpression(value, filterRules);
                if (
                    filtered.value.length > 0 &&
                    isExpression(filtered.value[0])
                ) {
                    properties.push([key, filtered.value[0]]);
                }
                errors.push(...filtered.errors);
            });

            return {
                value: [
                    {
                        ...expression,
                        properties: Object.fromEntries(properties),
                    },
                ],
                errors,
            };
        }
        case "EqualityExpression":
        case "InequalityExpression":
        case "LessThanExpression":
        case "InExpression":
        case "NullishCoalescingExpression":
        case "ModuloExpression":
        case "InstanceOfExpression":
        case "CommaExpression":
        case "LooseEqualityExpression":
        case "LooseInequalityExpression":
        case "BitwiseExpression":
        case "MoreThanExpression":
        case "LessThanOrEqualExpression":
        case "MoreThanOrEqualExpression": {
            const left = filterExpression(expression.left, filterRules);
            const right = filterExpression(expression.right, filterRules);
            if (
                left.value.length === 0 ||
                right.value.length === 0 ||
                !isExpression(left.value[0]) ||
                !isExpression(right.value[0])
            ) {
                return {
                    value: [],
                    errors: [...left.errors, ...right.errors],
                };
            }
            const exp = {
                ...expression,
                left: left.value[0],
                right: right.value[0],
            };
            return { value: [exp], errors: [...left.errors, ...right.errors] };
        }
        case "IncrementExpression":
        case "DecrementExpression":
        case "PrefixIncrementExpression":
        case "PrefixDecrementExpression": {
            return { value: [expression], errors: [] };
        }
        case "IncreaseExpression":
        case "DecreaseExpression": {
            const amount = filterExpression(expression.amount, filterRules);
            if (amount.value.length === 0 || !isExpression(amount.value[0])) {
                return { value: [], errors: [...amount.errors] };
            }
            return {
                value: [{ ...expression, amount: amount.value[0] }],
                errors: [...amount.errors],
            };
        }
        case "NegationExpression":
        case "UnaryExpression":
        case "ParenthesizedExpression":
        case "SpreadExpression": {
            const value = filterExpression(expression.value, filterRules);
            if (value.value.length === 0 || !isExpression(value.value[0])) {
                return { value: [], errors: [...value.errors] };
            }

            return {
                value: [{ ...expression, value: value.value[0] }],
                errors: [...value.errors],
            };
        }
        case "AssignmentExpression": {
            const target = filterForDestructuringTarget(
                expression.target,
                false,
                filterRules,
            );
            const value = filterExpression(expression.value, filterRules);
            if (
                target.value === null ||
                value.value.length === 0 ||
                !isExpression(value.value[0])
            ) {
                return {
                    value: [],
                    errors: [...target.errors, ...value.errors],
                };
            }

            return {
                value: [
                    {
                        ...expression,
                        target: target.value,
                        value: value.value[0],
                    },
                ],
                errors: [...target.errors, ...value.errors],
            };
        }
        case "ArrowFunctionExpression": {
            if (Array.isArray(expression.body)) {
                const body = filterAsts(expression.body, filterRules);

                if (!body.value.every(isAst)) {
                    return {
                        value: [],
                        errors: body.errors,
                    };
                }
                return {
                    value: [{ ...expression, body: body.value }],
                    errors: body.errors,
                };
            }

            const body = filterExpression(expression.body, filterRules);
            if (body.value.length === 0 || !isExpression(body.value[0])) {
                return { value: [], errors: [...body.errors] };
            }

            return {
                value: [{ ...expression, body: body.value[0] }],
                errors: body.errors,
            };
        }
        case "ClassExpression":
            return filterClass(expression, filterRules);
        case "FunctionExpression":
        case "ObjectMemberExpression": {
            const body = filterAsts(expression.body, filterRules);

            if (!body.value.every(isAst)) {
                return { value: [], errors: body.errors };
            }

            return {
                value: [{ ...expression, body: body.value }],
                errors: body.errors,
            };
        }
        case "NullExpression":
        case "RegexExpression": {
            return { value: [expression], errors: [] };
        }
        case "ThisExpression": {
            return { value: [expression], errors: [] };
        }
        case "SuperExpression": {
            return { value: [expression], errors: [] };
        }
        case "ComputedPropertyExpression": {
            const key = filterExpression(expression.key, filterRules);
            const value = filterExpression(expression.value, filterRules);
            const errors = [...key.errors, ...value.errors];
            if (
                key.value.length === 0 ||
                value.value.length === 0 ||
                !isExpression(key.value[0]) ||
                !isExpression(value.value[0])
            ) {
                return { value: [], errors };
            }

            return {
                value: [
                    {
                        ...expression,
                        key: key.value[0],
                        value: value.value[0],
                    },
                ],
                errors,
            };
        }
        case "ConditionalExpression": {
            const condition = filterExpression(
                expression.condition,
                filterRules,
            );
            const whenTrue = filterExpression(expression.whenTrue, filterRules);
            const whenFalse = filterExpression(
                expression.whenFalse,
                filterRules,
            );
            const errors = [
                ...condition.errors,
                ...whenTrue.errors,
                ...whenFalse.errors,
            ];
            if (
                condition.value.length === 0 ||
                whenTrue.value.length === 0 ||
                whenFalse.value.length === 0 ||
                !isExpression(condition.value[0]) ||
                !isExpression(whenTrue.value[0]) ||
                !isExpression(whenFalse.value[0])
            ) {
                return { value: [], errors };
            }

            return {
                value: [
                    {
                        ...expression,
                        condition: condition.value[0],
                        whenTrue: whenTrue.value[0],
                        whenFalse: whenFalse.value[0],
                    },
                ],
                errors,
            };
        }
        case "AwaitExpression":
        case "YieldExpression": {
            if (expression.value === null) {
                return { value: [expression], errors: [] };
            }
            const value = filterExpression(expression.value, filterRules);
            if (value.value.length === 0 || !isExpression(value.value[0])) {
                return { value: [], errors: value.errors };
            }

            return {
                value: [{ ...expression, value: value.value[0] }],
                errors: value.errors,
            };
        }
        case "NewExpression": {
            const callee = filterExpression(expression.callee, filterRules);
            if (callee.value.length === 0 || !isExpression(callee.value[0])) {
                return { value: [], errors: callee.errors };
            }

            const args = [];
            const errors = [...callee.errors];
            for (const arg of expression.arguments) {
                const filtered = filterExpression(arg, filterRules);
                if (
                    filtered.value.length === 0 ||
                    !isExpression(filtered.value[0])
                ) {
                    return {
                        value: [],
                        errors: [...errors, ...filtered.errors],
                    };
                }
                args.push(filtered.value[0]);
                errors.push(...filtered.errors);
            }

            return {
                value: [
                    { ...expression, callee: callee.value[0], arguments: args },
                ],
                errors,
            };
        }
        case "ImportExpression": {
            const source = filterExpression(expression.source, filterRules);
            if (source.value.length === 0 || !isExpression(source.value[0])) {
                return { value: [], errors: source.errors };
            }

            return {
                value: [{ ...expression, source: source.value[0] }],
                errors: source.errors,
            };
        }
        case "BooleanExpression": {
            return { value: [expression], errors: [] };
        }
        case "StringLiteralExpression": {
            const values = [];
            const errors = [];

            for (const value of expression.values) {
                const filtered = filterExpression(value, filterRules);
                if (
                    filtered.value.length === 0 ||
                    !isExpression(filtered.value[0])
                ) {
                    return { value: [], errors: [...filtered.errors] };
                }
                values.push(filtered.value[0]);
                errors.push(...filtered.errors);
            }
            return {
                value: [{ ...expression, values }],
                errors,
            };
        }
        case "CallExpression": {
            const callee = filterExpression(expression.callee, filterRules);
            if (callee.value.length === 0) {
                return { value: [], errors: callee.errors };
            }
            const args = [];
            const errors = [...callee.errors];
            for (const arg of expression.arguments) {
                const filtered = filterExpression(arg, filterRules);
                if (
                    filtered.value.length === 0 ||
                    !isExpression(filtered.value[0])
                ) {
                    return {
                        value: [],
                        errors: [...errors, ...filtered.errors],
                    };
                }
                args.push(filtered.value[0]);
                errors.push(...filtered.errors);
            }
            return {
                value: [
                    {
                        ...expression,
                        callee: callee.value[0] as typeof expression.callee,
                        arguments: args,
                    },
                ],
                errors,
            };
        }
        case "FunctionCallExpression": {
            const args = [];
            const errors = [];
            for (const arg of expression.arguments) {
                const filtered = filterExpression(arg, filterRules);
                if (
                    filtered.value.length === 0 ||
                    !isExpression(filtered.value[0])
                ) {
                    return { value: [], errors: [...filtered.errors] };
                }
                args.push(filtered.value[0]);
                errors.push(...filtered.errors);
            }
            return { value: [{ ...expression, arguments: args }], errors };
        }
        case "NameLookupExpression": {
            return { value: [expression], errors: [] };
        }
        case "ObjectPropertyExpression": {
            const object = filterExpression(expression.object, filterRules);
            const property = filterExpression(expression.property, filterRules);

            if (object.value.length === 0 || property.value.length === 0) {
                return {
                    value: [],
                    errors: [...object.errors, ...property.errors],
                };
            }

            return {
                value: [
                    {
                        ...expression,
                        object: object.value[0] as typeof expression.object,
                        property: property
                            .value[0] as typeof expression.property,
                    },
                ],
                errors: [...object.errors, ...property.errors],
            };
        }
        case "ObjectMethodCallExpression": {
            const object = filterExpression(expression.object, filterRules);
            const method = filterExpression(expression.method, filterRules);
            if (object.value.length === 0 || method.value.length === 0) {
                return {
                    value: [],
                    errors: [...object.errors, ...method.errors],
                };
            }

            const args = [];

            for (const arg of expression.arguments) {
                const filtered = filterExpression(arg, filterRules);
                if (
                    filtered.value.length === 0 ||
                    !isExpression(filtered.value[0])
                ) {
                    return { value: [], errors: [...filtered.errors] };
                }
                args.push(filtered.value[0]);
            }

            return {
                value: [
                    {
                        ...expression,
                        object: object.value[0] as typeof expression.object,
                        method: method.value[0] as typeof expression.method,
                        arguments: args,
                    },
                ],
                errors: [...object.errors, ...method.errors],
            };
        }
        case "ArrayAccessExpression": {
            const array = filterExpression(expression.array, filterRules);
            const index = filterExpression(expression.index, filterRules);
            if (
                array.value.length === 0 ||
                index.value.length === 0 ||
                !isExpression(index.value[0])
            ) {
                return {
                    value: [],
                    errors: [...array.errors, ...index.errors],
                };
            }
            return {
                value: [
                    {
                        ...expression,
                        array: array.value[0] as typeof expression.array,
                        index: index.value[0],
                    },
                ],
                errors: [...array.errors, ...index.errors],
            };
        }
        case "AdditionExpression":
        case "SubtractionExpression":
        case "MultiplicationExpression":
        case "DivisionExpression":
        case "AndExpression":
        case "OrExpression": {
            const left = filterExpression(expression.left, filterRules);
            const right = filterExpression(expression.right, filterRules);
            if (
                left.value.length === 0 ||
                right.value.length === 0 ||
                !isExpression(left.value[0]) ||
                !isExpression(right.value[0])
            ) {
                return {
                    value: [],
                    errors: [...left.errors, ...right.errors],
                };
            }
            return {
                value: [
                    {
                        ...expression,
                        left: left.value[0],
                        right: right.value[0],
                    },
                ],
                errors: [...left.errors, ...right.errors],
            };
        }
    }
}

function filterNode(
    node: JsNode,
    filterRules: FilterRule<JsNode>[],
): FilterResult<JsNode[], JsNode> {
    if (isExpression(node)) {
        return filterExpression(node, filterRules);
    } else if (isAst(node)) {
        return filterAst(node, filterRules);
    }
    return { value: [], errors: [] };
}

export function filterProgram(
    program: Program,
    filterRules: FilterRule<JsNode>[],
): FilterResult<Program, JsNode> {
    const filteredStatements = program.map((node) =>
        filterNode(node, filterRules),
    );

    const values = filteredStatements.flatMap((result) => result.value);
    const errors = filteredStatements.flatMap((result) => result.errors);
    const program_: Program = values;

    return { value: program_, errors };
}
export function getRootObjectName(expression: Expression): string | null {
    switch (expression.kind) {
        case "NameLookupExpression": {
            return expression.name;
        }
        case "ObjectPropertyExpression":
        case "ObjectMethodCallExpression": {
            return getRootObjectName(expression.object);
        }
        case "ArrayAccessExpression": {
            return getRootObjectName(expression.array);
        }
        case "NewExpression": {
            return getRootObjectName(expression.callee);
        }
        default: {
            return null;
        }
    }
}
