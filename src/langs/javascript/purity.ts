import type {
    AssignmentTarget,
    ClassicForLoop,
    Expression,
    ForArrayPattern,
    ForDestructuringElement,
    ForDestructuringPattern,
    ForDestructuringProperty,
    ForDestructuringTarget,
    ForInOfLoop,
    FunctionDeclaration,
    JsNode,
    LetListStatement,
    ForObjectPattern,
    Program,
    Purity,
} from "./types.ts";
import {
    isForArrayHole,
    isForDestructuringPattern,
    isJsNode,
} from "./types.ts";

const mutatingMethods = new Set([
    "add",
    "clear",
    "copyWithin",
    "delete",
    "fill",
    "pop",
    "push",
    "reverse",
    "set",
    "shift",
    "sort",
    "splice",
    "unshift",
]);

function combinePurity(left: Purity, right: Purity): Purity {
    if (left === "HasSideEffects" || right === "HasSideEffects") {
        return "HasSideEffects";
    }
    if (left === "ModifiesInputs" || right === "ModifiesInputs") {
        return "ModifiesInputs";
    }
    return "Pure";
}

function addDestructuringElementLocalNames(
    element: ForDestructuringElement,
    names: Set<string>,
): void {
    const target = element.target;
    if (target.kind === "NameLookupExpression") {
        names.add(target.name);
        return;
    }
    if (isForDestructuringPattern(target)) {
        addDestructuringLocalNames(target, names);
    }
}

function addDestructuringLocalNames(
    pattern: ForDestructuringPattern,
    names: Set<string>,
): void {
    if (pattern.kind === "ForArrayPattern") {
        for (const element of pattern.elements) {
            if (isForArrayHole(element)) continue;
            addDestructuringElementLocalNames(element, names);
        }
        return;
    }
    for (const property of pattern.properties) {
        addDestructuringElementLocalNames(property.element, names);
    }
}

function addForInOfDeclarationLocalNames(
    init: ForInOfLoop["init"],
    names: Set<string>,
): void {
    if (!("declarationKind" in init)) return;
    if ("pattern" in init) {
        addDestructuringLocalNames(init.pattern, names);
        return;
    }
    names.add(init.name);
}

function localNames(
    nodes: FunctionDeclaration["body"],
    parameters: string[],
): Set<string> {
    const names = new Set(parameters);
    const visited = new WeakSet();

    function visit(value: unknown): void {
        if (Array.isArray(value)) {
            if (visited.has(value)) {
                return;
            }
            visited.add(value);
            for (const child of value) {
                visit(child);
            }
            return;
        }
        if (!value || typeof value !== "object") {
            return;
        }
        if (visited.has(value)) {
            return;
        }
        visited.add(value);
        if (isJsNode(value)) {
            if (
                value.kind === "FunctionDeclaration" ||
                value.kind === "FunctionExpression" ||
                value.kind === "ArrowFunctionExpression"
            ) {
                return;
            }
            if (
                value.kind === "LetStatement" ||
                value.kind === "ConstStatement"
            ) {
                names.add(value.name);
            } else if (value.kind === "LetListStatement") {
                for (const name of value.names) {
                    names.add(name);
                }
            } else if (value.kind === "DestructuringDeclaration") {
                addDestructuringLocalNames(value.pattern, names);
            } else if (value.kind === "ForInOfLoop") {
                addForInOfDeclarationLocalNames(value.init, names);
            }
        }
        for (const child of Object.values(value)) {
            visit(child);
        }
    }

    visit(nodes);
    return names;
}

function inspectNodes(
    nodes: JsNode[],
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    let purity: Purity = "Pure";
    for (const node of nodes) {
        purity = combinePurity(
            purity,
            inspectNode(node, bindings, functions, activeNodes),
        );
    }
    return purity;
}

function inspectExpressions(
    expressions: Expression[],
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    return inspectNodes(expressions, bindings, functions, activeNodes);
}

function inspectOptionalNode(
    node: JsNode | null | undefined,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    return node ? inspectNode(node, bindings, functions, activeNodes) : "Pure";
}

function inspectNode(
    node: JsNode,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    if (activeNodes.has(node)) {
        return "HasSideEffects";
    }

    activeNodes.add(node);
    try {
        return inspectNodeMembers(node, bindings, functions, activeNodes);
    } finally {
        activeNodes.delete(node);
    }
}

function inspectClassicForInit(
    init: ClassicForLoop["init"],
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    if (!init) return "Pure";
    if (init.kind !== "ForLoopInit") {
        return inspectNode(init, bindings, functions, activeNodes);
    }

    let purity: Purity = "Pure";
    for (const declaration of init.declarations) {
        if (!declaration.value) continue;
        const valuePurity = inspectNode(
            declaration.value,
            bindings,
            functions,
            activeNodes,
        );
        purity = combinePurity(purity, valuePurity);
    }
    return purity;
}

function inspectAssignmentTarget(
    target: AssignmentTarget,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    const targetPurity = inspectNode(target, bindings, functions, activeNodes);
    if (target.kind === "NameLookupExpression" && bindings.has(target.name)) {
        return targetPurity;
    }

    return combinePurity("ModifiesInputs", targetPurity);
}

function inspectForInOfInitializer(
    node: ForInOfLoop,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    if (node.await) return "HasSideEffects";
    if ("declarationKind" in node.init && "name" in node.init) return "Pure";
    if ("declarationKind" in node.init) {
        return inspectForDestructuringPattern(
            node.init.pattern,
            true,
            bindings,
            functions,
            activeNodes,
        );
    }
    if (isForDestructuringPattern(node.init)) {
        return inspectForDestructuringPattern(
            node.init,
            false,
            bindings,
            functions,
            activeNodes,
        );
    }
    return inspectAssignmentTarget(node.init, bindings, functions, activeNodes);
}

function inspectForInOfLoop(
    node: ForInOfLoop,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    const initializerPurity = inspectForInOfInitializer(
        node,
        bindings,
        functions,
        activeNodes,
    );
    const iterablePurity = inspectNode(
        node.iterable,
        bindings,
        functions,
        activeNodes,
    );
    const bodyPurity = inspectNodes(
        node.body,
        bindings,
        functions,
        activeNodes,
    );
    return combinePurity(
        initializerPurity,
        combinePurity(iterablePurity, bodyPurity),
    );
}

function inspectForDestructuringTarget(
    target: ForDestructuringTarget,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    if (isForDestructuringPattern(target)) {
        return inspectForDestructuringPattern(
            target,
            isDeclaration,
            bindings,
            functions,
            activeNodes,
        );
    }
    if (isDeclaration) return "Pure";
    return inspectAssignmentTarget(target, bindings, functions, activeNodes);
}

function inspectForDestructuringElement(
    element: ForDestructuringElement,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    const targetPurity = inspectForDestructuringTarget(
        element.target,
        isDeclaration,
        bindings,
        functions,
        activeNodes,
    );
    const defaultPurity = inspectOptionalNode(
        element.defaultValue,
        bindings,
        functions,
        activeNodes,
    );
    return combinePurity(targetPurity, defaultPurity);
}

function inspectForArrayDestructuringPattern(
    pattern: ForArrayPattern,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    let purity: Purity = "Pure";
    for (const element of pattern.elements) {
        if (isForArrayHole(element)) continue;
        purity = combinePurity(
            purity,
            inspectForDestructuringElement(
                element,
                isDeclaration,
                bindings,
                functions,
                activeNodes,
            ),
        );
    }
    return purity;
}

function inspectForDestructuringProperty(
    property: ForDestructuringProperty,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    let keyPurity: Purity = "Pure";
    if (property.key !== null && typeof property.key !== "string") {
        keyPurity = inspectNode(property.key, bindings, functions, activeNodes);
    }
    const elementPurity = inspectForDestructuringElement(
        property.element,
        isDeclaration,
        bindings,
        functions,
        activeNodes,
    );
    return combinePurity(keyPurity, elementPurity);
}

function inspectForObjectDestructuringPattern(
    pattern: ForObjectPattern,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    let purity: Purity = "Pure";
    for (const property of pattern.properties) {
        const propertyPurity = inspectForDestructuringProperty(
            property,
            isDeclaration,
            bindings,
            functions,
            activeNodes,
        );
        purity = combinePurity(purity, propertyPurity);
    }
    return purity;
}

function inspectForDestructuringPattern(
    pattern: ForDestructuringPattern,
    isDeclaration: boolean,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    if (pattern.kind === "ForArrayPattern") {
        return inspectForArrayDestructuringPattern(
            pattern,
            isDeclaration,
            bindings,
            functions,
            activeNodes,
        );
    }
    return inspectForObjectDestructuringPattern(
        pattern,
        isDeclaration,
        bindings,
        functions,
        activeNodes,
    );
}

function inspectVariableDeclarationList(
    node: LetListStatement,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    let purity: Purity = "Pure";
    for (const initializer of node.initializers ?? []) {
        if (!initializer.value) continue;

        const valuePurity = inspectNode(
            initializer.value,
            bindings,
            functions,
            activeNodes,
        );
        purity = combinePurity(purity, valuePurity);
    }
    return purity;
}

function inspectNodeMembers(
    node: JsNode,
    bindings: Set<string>,
    functions: Map<string, Purity>,
    activeNodes: WeakSet<object>,
): Purity {
    switch (node.kind) {
        case "NumberExpression":
        case "StringExpression":
        case "NullExpression":
        case "RegexExpression":
        case "BooleanExpression":
        case "ThisExpression":
        case "SuperExpression":
        case "NameLookupExpression":
        case "ContinueStatement":
        case "BreakStatement":
        case "ExportNamedStatement":
        case "ExportFromStatement":
        case "InterfaceDeclaration":
        case "TypeAliasDeclaration":
            return "Pure";
        case "LetListStatement":
            return inspectVariableDeclarationList(
                node,
                bindings,
                functions,
                activeNodes,
            );
        case "DestructuringDeclaration":
            return combinePurity(
                inspectNode(node.value, bindings, functions, activeNodes),
                inspectForDestructuringPattern(
                    node.pattern,
                    true,
                    bindings,
                    functions,
                    activeNodes,
                ),
            );
        case "EnumDeclaration":
        case "TypeScriptClassMember":
        case "DecoratedDeclaration":
            return "HasSideEffects";
        case "FunctionDeclaration":
            return functions.get(node.name) ?? "HasSideEffects";
        case "ArrowFunctionExpression": {
            const arrowBindings = new Set([...bindings, ...node.parameters]);
            if (Array.isArray(node.body)) {
                for (const name of localNames(node.body, [])) {
                    arrowBindings.add(name);
                }
                return inspectNodes(
                    node.body,
                    arrowBindings,
                    functions,
                    activeNodes,
                );
            }
            return inspectNode(
                node.body,
                arrowBindings,
                functions,
                activeNodes,
            );
        }
        case "FunctionExpression":
        case "ObjectMemberExpression": {
            const memberBindings = new Set([...bindings, ...node.parameters]);
            for (const name of localNames(node.body, [])) {
                memberBindings.add(name);
            }
            return inspectNodes(
                node.body,
                memberBindings,
                functions,
                activeNodes,
            );
        }
        case "AssignmentExpression": {
            const targetPurity = inspectForDestructuringTarget(
                node.target,
                false,
                bindings,
                functions,
                activeNodes,
            );
            const valuePurity = inspectNode(
                node.value,
                bindings,
                functions,
                activeNodes,
            );
            return combinePurity(targetPurity, valuePurity);
        }
        case "IncrementExpression":
        case "DecrementExpression":
        case "PrefixIncrementExpression":
        case "PrefixDecrementExpression":
            return typeof node.variable === "string"
                ? bindings.has(node.variable)
                    ? "Pure"
                    : "ModifiesInputs"
                : inspectAssignmentTarget(
                      node.variable,
                      bindings,
                      functions,
                      activeNodes,
                  );
        case "IncreaseExpression":
        case "DecreaseExpression":
            return combinePurity(
                typeof node.variable === "string"
                    ? bindings.has(node.variable)
                        ? "Pure"
                        : "ModifiesInputs"
                    : inspectAssignmentTarget(
                          node.variable,
                          bindings,
                          functions,
                          activeNodes,
                      ),
                inspectNode(node.amount, bindings, functions, activeNodes),
            );
        case "CallExpression":
            return combinePurity(
                "HasSideEffects",
                combinePurity(
                    inspectNode(node.callee, bindings, functions, activeNodes),
                    inspectExpressions(
                        node.arguments,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                ),
            );
        case "FunctionCallExpression":
            return combinePurity(
                functions.get(node.functionName) ?? "HasSideEffects",
                inspectExpressions(
                    node.arguments,
                    bindings,
                    functions,
                    activeNodes,
                ),
            );
        case "ObjectMethodCallExpression": {
            const callPurity =
                node.method.kind === "NameLookupExpression" &&
                mutatingMethods.has(node.method.name)
                    ? "ModifiesInputs"
                    : "HasSideEffects";
            return combinePurity(
                callPurity,
                combinePurity(
                    inspectNode(node.object, bindings, functions, activeNodes),
                    combinePurity(
                        inspectNode(
                            node.method,
                            bindings,
                            functions,
                            activeNodes,
                        ),
                        inspectExpressions(
                            node.arguments,
                            bindings,
                            functions,
                            activeNodes,
                        ),
                    ),
                ),
            );
        }
        case "NewExpression":
            return combinePurity(
                "HasSideEffects",
                combinePurity(
                    inspectNode(node.callee, bindings, functions, activeNodes),
                    inspectExpressions(
                        node.arguments,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                ),
            );
        case "ImportExpression":
            return combinePurity(
                "HasSideEffects",
                inspectNode(node.source, bindings, functions, activeNodes),
            );
        case "ComputedPropertyExpression":
            return combinePurity(
                inspectNode(node.key, bindings, functions, activeNodes),
                inspectNode(node.value, bindings, functions, activeNodes),
            );
        case "ConditionalExpression":
            return combinePurity(
                inspectNode(node.condition, bindings, functions, activeNodes),
                combinePurity(
                    inspectNode(
                        node.whenTrue,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                    inspectNode(
                        node.whenFalse,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                ),
            );
        case "AwaitExpression":
            return combinePurity(
                "HasSideEffects",
                inspectNode(node.value, bindings, functions, activeNodes),
            );
        case "YieldExpression":
            if (!node.value) return "HasSideEffects";
            return combinePurity(
                "HasSideEffects",
                inspectNode(node.value, bindings, functions, activeNodes),
            );
        case "ImportStatement":
            return "HasSideEffects";
        case "ArrayExpression":
            return inspectExpressions(
                node.elements.filter((element) => element.kind !== "ArrayHole"),
                bindings,
                functions,
                activeNodes,
            );
        case "ObjectExpression":
            return inspectExpressions(
                Object.values(node.properties),
                bindings,
                functions,
                activeNodes,
            );
        case "StringLiteralExpression":
            return inspectExpressions(
                node.values,
                bindings,
                functions,
                activeNodes,
            );
        case "TaggedTemplateExpression":
            return combinePurity(
                "HasSideEffects",
                combinePurity(
                    inspectNode(node.tag, bindings, functions, activeNodes),
                    inspectNode(
                        node.template,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                ),
            );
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
        case "MoreThanOrEqualExpression":
        case "AdditionExpression":
        case "SubtractionExpression":
        case "MultiplicationExpression":
        case "DivisionExpression":
        case "AndExpression":
        case "OrExpression":
            return combinePurity(
                inspectNode(node.left, bindings, functions, activeNodes),
                inspectNode(node.right, bindings, functions, activeNodes),
            );
        case "NegationExpression":
        case "UnaryExpression":
        case "ParenthesizedExpression":
        case "SpreadExpression":
            return inspectNode(node.value, bindings, functions, activeNodes);
        case "ObjectPropertyExpression":
            return combinePurity(
                inspectNode(node.object, bindings, functions, activeNodes),
                inspectNode(node.property, bindings, functions, activeNodes),
            );
        case "ArrayAccessExpression":
            return combinePurity(
                inspectNode(node.array, bindings, functions, activeNodes),
                inspectNode(node.index, bindings, functions, activeNodes),
            );
        case "LetStatement":
        case "ConstStatement":
            return inspectNode(node.value, bindings, functions, activeNodes);
        case "BlockStatement":
        case "LabeledStatement":
            return inspectNodes(node.body, bindings, functions, activeNodes);
        case "IfStatement": {
            let purity = combinePurity(
                inspectNode(node.condition, bindings, functions, activeNodes),
                inspectNodes(node.thenBranch, bindings, functions, activeNodes),
            );
            purity = combinePurity(
                purity,
                inspectOptionalNode(
                    node.elseIf,
                    bindings,
                    functions,
                    activeNodes,
                ),
            );
            return combinePurity(
                purity,
                node.elseBranch
                    ? inspectNodes(
                          node.elseBranch,
                          bindings,
                          functions,
                          activeNodes,
                      )
                    : "Pure",
            );
        }
        case "ClassicForLoop":
            return combinePurity(
                inspectClassicForInit(
                    node.init,
                    bindings,
                    functions,
                    activeNodes,
                ),
                combinePurity(
                    inspectOptionalNode(
                        node.condition,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                    combinePurity(
                        inspectOptionalNode(
                            node.increment,
                            bindings,
                            functions,
                            activeNodes,
                        ),
                        inspectNodes(
                            node.body,
                            bindings,
                            functions,
                            activeNodes,
                        ),
                    ),
                ),
            );
        case "ForInOfLoop":
            return inspectForInOfLoop(node, bindings, functions, activeNodes);
        case "DoWhileLoop":
            return combinePurity(
                inspectNode(node.condition, bindings, functions, activeNodes),
                inspectNodes(node.body, bindings, functions, activeNodes),
            );
        case "ClassDeclaration":
        case "ClassExpression":
            return combinePurity(
                inspectOptionalNode(
                    node.superClass,
                    bindings,
                    functions,
                    activeNodes,
                ),
                inspectNodes(node.body, bindings, functions, activeNodes),
            );
        case "ReturnStatement":
            return inspectOptionalNode(
                node.value,
                bindings,
                functions,
                activeNodes,
            );
        case "ThrowStatement":
            return inspectNode(node.value, bindings, functions, activeNodes);
        case "TryCatchStatement":
            return combinePurity(
                inspectNodes(node.tryBlock, bindings, functions, activeNodes),
                inspectNodes(node.catchBlock, bindings, functions, activeNodes),
            );
        case "TryFinallyStatement":
            return combinePurity(
                inspectNodes(node.tryBlock, bindings, functions, activeNodes),
                combinePurity(
                    node.catchBlock
                        ? inspectNodes(
                              node.catchBlock,
                              bindings,
                              functions,
                              activeNodes,
                          )
                        : "Pure",
                    inspectNodes(
                        node.finallyBlock,
                        bindings,
                        functions,
                        activeNodes,
                    ),
                ),
            );
        case "ImportNamespaceStatement":
            return "HasSideEffects";
        case "ExportDeclarationStatement":
            return inspectNode(
                node.declaration,
                bindings,
                functions,
                activeNodes,
            );
        case "ExportDefaultStatement":
            return inspectNode(node.value, bindings, functions, activeNodes);
        case "LineTerminatedExpression":
            return inspectExpressions(
                node.expressions,
                bindings,
                functions,
                activeNodes,
            );
    }
}

function collectFunctions(
    value: unknown,
    functions: Map<string, FunctionDeclaration>,
    visited: WeakSet<object>,
): void {
    if (Array.isArray(value)) {
        if (visited.has(value)) {
            return;
        }
        visited.add(value);
        for (const child of value) {
            collectFunctions(child, functions, visited);
        }
        return;
    }
    if (!value || typeof value !== "object") {
        return;
    }
    if (visited.has(value)) {
        return;
    }
    visited.add(value);
    if (isJsNode(value) && value.kind === "FunctionDeclaration") {
        functions.set(value.name, value);
    }
    for (const child of Object.values(value)) {
        collectFunctions(child, functions, visited);
    }
}

export function checkPurity(program: Program): Purity {
    const declarations = new Map<string, FunctionDeclaration>();
    collectFunctions(program, declarations, new WeakSet());

    const functions = new Map<string, Purity>();
    for (const name of declarations.keys()) {
        functions.set(name, "Pure");
    }

    const maximumPasses = declarations.size * 2 + 1;
    for (let pass = 0; pass < maximumPasses; pass++) {
        let changed = false;
        for (const [name, declaration] of declarations) {
            const bindings = localNames(
                declaration.body,
                declaration.parameters,
            );
            let purity: Purity = "Pure";
            for (const statement of declaration.body) {
                purity = combinePurity(
                    purity,
                    inspectNode(statement, bindings, functions, new WeakSet()),
                );
            }
            const currentPurity = functions.get(name) ?? "Pure";
            const nextPurity = combinePurity(currentPurity, purity);
            if (nextPurity !== currentPurity) {
                functions.set(name, nextPurity);
                changed = true;
            }
        }
        if (!changed) {
            break;
        }
    }

    let purity: Purity = "Pure";
    for (const node of program) {
        purity = combinePurity(
            purity,
            inspectNode(node, new Set(), functions, new WeakSet()),
        );
    }
    return purity;
}
