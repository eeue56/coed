import { renderType, renderTypeParameter } from "./generate/type.ts";
import {
    prepareProgramForJavaScript,
    prepareProgramForTypeScript,
} from "./generate/utils/prepare.ts";
import {
    requiresTranspile,
    transpileProgram,
} from "./generate/utils/transpile.ts";
import {
    isExpression,
    isForArrayHole,
    isForDestructuringPattern,
    type AssignmentTarget,
    type Ast,
    type ClassDeclaration,
    type ClassExpression,
    type ClassicForLoop,
    type ClassicForLoopInit,
    type Expression,
    type ForArrayPattern,
    type ForArrayPatternElement,
    type ForDestructuringElement,
    type ForDestructuringPattern,
    type ForDestructuringProperty,
    type ForDestructuringTarget,
    type ForInOfLoop,
    type LetListStatement,
    type Program,
} from "./types.ts";

function indent(level: number, str: string): string {
    if (level === 0) {
        return str;
    }

    return str
        .split("\n")
        .map((line) => "    ".repeat(level) + line)
        .join("\n");
}

function generateParameters(fn: {
    parameters: string[];
    restParameterIndex?: number;
}): string {
    return fn.parameters
        .map((name, index) =>
            index === fn.restParameterIndex ? `...${name}` : name,
        )
        .join(", ");
}

function identifierOrString(name: string): string {
    return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name)
        ? name
        : escapeScriptEndTag(JSON.stringify(name));
}

function escapeScriptEndTag(value: string): string {
    return value.replace(/<\/script(?=[\t\n\f\r />])/gi, "\\u003c/script");
}

function shouldTerminateTopLevelExpression(expression: Expression): boolean {
    return (
        expression.kind === "FunctionCallExpression" ||
        expression.kind === "ObjectMethodCallExpression" ||
        expression.kind === "TaggedTemplateExpression"
    );
}

function generateStatements(statements: Ast[]): string {
    return statements.map((statement) => generateAST(statement, 0)).join("\n");
}

function generateStatementExpression(expression: Expression): string {
    const generated = generateExpression(expression);
    return expression.kind === "FunctionExpression"
        ? `(${generated})`
        : generated;
}

function generateBlock(statements: Ast[], level: number): string {
    if (statements.length === 0) {
        return "{}";
    }

    return `{
${indent(level + 1, generateStatements(statements))}
${indent(level, "}")}`;
}

function generateClassBody(statements: Ast[], level: number): string {
    if (statements.length === 0) {
        return "{}";
    }

    const methods = statements.map((statement) => {
        if (statement.kind === "TypeScriptClassMember") {
            return generateWithJsDoc(
                statement,
                level + 1,
                indent(level + 1, statement.source),
            );
        }

        if (statement.kind === "DecoratedDeclaration") {
            return generateAST(statement, level + 1);
        }

        if (statement.kind !== "FunctionDeclaration") {
            return generateAST(statement, level + 1);
        }

        const asyncPrefix = statement.isAsync ? "async " : "";
        const generatorMarker = statement.isGenerator ? "*" : "";
        const returnType = statement.returnTypeAnnotation
            ? `: ${renderType(statement.returnTypeAnnotation)}`
            : "";
        return generateWithJsDoc(
            statement,
            level + 1,
            indent(
                level + 1,
                `${asyncPrefix}${generatorMarker}${statement.name}(${generateParameters(statement)})${returnType} ${generateBlock(statement.body, 0)}`,
            ),
        );
    });

    return `{
${methods.join("\n")}
${indent(level, "}")}`;
}

function generateClass(
    ast: ClassDeclaration | ClassExpression,
    level: number,
): string {
    const typeParameters = ast.typeParameters?.length
        ? `<${ast.typeParameters.map(renderTypeParameter).join(", ")}>`
        : "";
    const superClassPart = ast.superClass
        ? ` extends ${generateExpression(ast.superClass)}${ast.superTypeArguments ? `<${ast.superTypeArguments.map(renderType).join(", ")}>` : ""}`
        : "";
    const implementsPart = ast.implementsTypes?.length
        ? ` implements ${ast.implementsTypes.map(renderType).join(", ")}`
        : "";
    return `class${ast.name ? ` ${ast.name}` : ""}${typeParameters}${superClassPart}${implementsPart} ${generateClassBody(ast.body, level)}`;
}

function generateForLoopInitDeclaration(
    declaration: ClassicForLoopInit["declarations"][number],
): string {
    const typeAnnotation = declaration.typeAnnotation
        ? `: ${renderType(declaration.typeAnnotation)}`
        : "";
    const value = declaration.value
        ? ` = ${generateExpression(declaration.value)}`
        : "";
    return `${declaration.name}${typeAnnotation}${value}`;
}

function generateForInit(ast: ClassicForLoop["init"]): string {
    if (!ast) return "";
    if (ast.kind === "ForLoopInit") {
        const declarations = ast.declarations
            .map(generateForLoopInitDeclaration)
            .join(", ");
        return `${ast.declarationKind} ${declarations}`;
    }

    switch (ast.kind) {
        case "LetStatement": {
            return `let ${ast.name} = ${generateExpression(ast.value)}`;
        }
        case "ConstStatement": {
            return `const ${ast.name} = ${generateExpression(ast.value)}`;
        }
        default:
            return generateExpression(ast);
    }
}

function generateForDestructuringTarget(
    target: ForDestructuringTarget,
): string {
    if (isForDestructuringPattern(target)) {
        return generateForDestructuringPattern(target);
    }

    return generateExpression(target);
}

function generateUpdateTarget(
    target: string | AssignmentTarget,
    level = 0,
): string {
    return typeof target === "string"
        ? target
        : generateExpression(target, level);
}

function generateAssignmentExpression(
    expression: Extract<Expression, { kind: "AssignmentExpression" }>,
    level: number,
): string {
    const target = isForDestructuringPattern(expression.target)
        ? generateForDestructuringPattern(expression.target)
        : generateExpression(expression.target, level);
    const assignment = `${target} ${expression.operator ?? "="} ${generateExpression(expression.value, level)}`;
    if (
        isForDestructuringPattern(expression.target) &&
        expression.target.kind === "ForObjectPattern"
    ) {
        return `(${assignment})`;
    }

    return assignment;
}

function generateForDestructuringElement(
    element: ForDestructuringElement,
): string {
    let target = generateForDestructuringTarget(element.target);
    if (element.rest) target = `...${target}`;
    if (element.defaultValue) {
        target += ` = ${generateExpression(element.defaultValue)}`;
    }
    return target;
}

function generateForDestructuringProperty(
    property: ForDestructuringProperty,
): string {
    const element = generateForDestructuringElement(property.element);
    if (property.key === null) return element;
    if (typeof property.key === "string") {
        return `${escapeScriptEndTag(property.key)}: ${element}`;
    }

    return `[${generateExpression(property.key)}]: ${element}`;
}

function generateForArrayPatternElement(
    element: ForArrayPatternElement,
): string {
    if (isForArrayHole(element)) return "";
    return generateForDestructuringElement(element);
}

function generateForArrayPattern(pattern: ForArrayPattern): string {
    const elements = pattern.elements.map(generateForArrayPatternElement);
    let content = elements.join(", ");
    const lastElement = pattern.elements[pattern.elements.length - 1];
    if (pattern.elements.length > 0 && isForArrayHole(lastElement)) {
        content += ",";
    }

    return `[${content}]`;
}

function generateForDestructuringPattern(
    pattern: ForDestructuringPattern,
): string {
    if (pattern.kind === "ForArrayPattern") {
        return generateForArrayPattern(pattern);
    }

    const properties = pattern.properties.map(generateForDestructuringProperty);
    return `{ ${properties.join(", ")} }`;
}

function generateForInOfInitializer(init: ForInOfLoop["init"]): string {
    if ("declarationKind" in init && "name" in init) {
        return `${init.declarationKind} ${init.name}`;
    }
    if ("declarationKind" in init) {
        return `${init.declarationKind} ${generateForDestructuringPattern(init.pattern)}`;
    }
    return generateForDestructuringTarget(init);
}

function generateForInOfLoop(ast: ForInOfLoop, level: number): string {
    const initializer = generateForInOfInitializer(ast.init);
    const iterable = generateExpression(ast.iterable);
    const body = generateBlock(ast.body, level);
    let awaitKeyword = "";
    if (ast.await) awaitKeyword = " await";
    return indent(
        level,
        `for${awaitKeyword} (${initializer} ${ast.operator} ${iterable}) ${body}`,
    );
}

function additionExpressionTermCount(expression: Expression): number {
    if (expression.kind !== "AdditionExpression") {
        return 1;
    }

    return (
        additionExpressionTermCount(expression.left) +
        additionExpressionTermCount(expression.right)
    );
}

function formatMultilineValueAtLevel(
    value: string,
    level: number,
    prefix: string,
): string {
    if (!value.includes("\n")) {
        return indent(level, `${prefix}${value}`);
    }

    const [firstLine, ...restLines] = value.split("\n");
    return `${indent(level, `${prefix}${firstLine}`)}\n${restLines.join("\n")}`;
}

function shouldMultilineObject(
    expression: Extract<Expression, { kind: "ObjectExpression" }>,
): boolean {
    const entries = Object.entries(expression.properties);

    if (entries.length <= 1) {
        return false;
    }

    return true;
}

function shouldMultilineArray(
    expression: Extract<Expression, { kind: "ArrayExpression" }>,
): boolean {
    if (expression.elements.length === 0) {
        return false;
    }

    return expression.elements.some(
        (element) =>
            element.kind === "ObjectExpression" ||
            element.kind === "ArrayExpression" ||
            element.kind === "StringLiteralExpression",
    );
}

function generateExpressionContent(expression: Expression, level = 0): string {
    switch (expression.kind) {
        case "NumberExpression":
            return Object.is(expression.value, -0)
                ? "-0"
                : `${expression.value}`;
        case "StringExpression":
            return escapeScriptEndTag(JSON.stringify(expression.value));
        case "ArrayExpression": {
            if (expression.elements.length === 0) {
                return "[]";
            }

            const generatedElements = expression.elements.map((element) =>
                element.kind === "ArrayHole"
                    ? ""
                    : generateExpression(element, level + 1),
            );
            const lastElement =
                expression.elements[expression.elements.length - 1];
            const trailingComma = lastElement.kind === "ArrayHole" ? "," : "";

            if (!shouldMultilineArray(expression)) {
                return `[${generatedElements.join(", ")}${trailingComma}]`;
            }

            const lines = generatedElements.map((value) =>
                formatMultilineValueAtLevel(value, level + 1, ""),
            );

            return `[\n${lines.join(",\n")}${trailingComma}\n${indent(level, "]")}`;
        }
        case "ObjectExpression": {
            const properties = Object.entries(expression.properties).map(
                ([key, value]) => ({
                    prefix:
                        value.kind === "SpreadExpression" ||
                        value.kind === "ComputedPropertyExpression" ||
                        value.kind === "ObjectMemberExpression"
                            ? ""
                            : `${escapeScriptEndTag(JSON.stringify(key))}: `,
                    value: generateExpression(value, level + 1),
                }),
            );

            if (properties.length === 0) {
                return "{}";
            }

            if (!shouldMultilineObject(expression)) {
                return `{ ${properties[0].prefix}${properties[0].value} }`;
            }

            const lines = properties.map((property) =>
                formatMultilineValueAtLevel(
                    property.value,
                    level + 1,
                    property.prefix,
                ),
            );

            return `{\n${lines.join(",\n")}\n${indent(level, "}")}`;
        }
        case "EqualityExpression": {
            return `${generateExpression(expression.left, level)} === ${generateExpression(expression.right, level)}`;
        }
        case "InequalityExpression": {
            return `${generateExpression(expression.left, level)} !== ${generateExpression(expression.right, level)}`;
        }
        case "LessThanExpression": {
            return `${generateExpression(expression.left, level)} < ${generateExpression(expression.right, level)}`;
        }
        case "InExpression": {
            return `${generateExpression(expression.left, level)} in ${generateExpression(expression.right, level)}`;
        }
        case "BitwiseExpression": {
            return `${generateExpression(expression.left, level)} ${expression.operator} ${generateExpression(expression.right, level)}`;
        }
        case "InstanceOfExpression": {
            return `${generateExpression(expression.left, level)} instanceof ${generateExpression(expression.right, level)}`;
        }
        case "UnaryExpression": {
            return `${expression.operator}${/^[a-z]/.test(expression.operator) ? " " : ""}${generateExpression(expression.value, level)}`;
        }
        case "ComputedPropertyExpression": {
            return `[${generateExpression(expression.key, level)}]: ${generateExpression(expression.value, level)}`;
        }
        case "ParenthesizedExpression": {
            return `(${generateExpression(expression.value, level)})`;
        }
        case "ModuloExpression": {
            return `${generateExpression(expression.left, level)} % ${generateExpression(expression.right, level)}`;
        }
        case "NullishCoalescingExpression": {
            return `${generateExpression(expression.left, level)} ?? ${generateExpression(expression.right, level)}`;
        }
        case "MoreThanExpression": {
            return `${generateExpression(expression.left, level)} > ${generateExpression(expression.right, level)}`;
        }
        case "LessThanOrEqualExpression": {
            return `${generateExpression(expression.left, level)} <= ${generateExpression(expression.right, level)}`;
        }
        case "MoreThanOrEqualExpression": {
            return `${generateExpression(expression.left, level)} >= ${generateExpression(expression.right, level)}`;
        }
        case "IncrementExpression": {
            return `${generateUpdateTarget(expression.variable, level)}++`;
        }
        case "DecrementExpression": {
            return `${generateUpdateTarget(expression.variable, level)}--`;
        }
        case "IncreaseExpression": {
            return `${generateUpdateTarget(expression.variable, level)} += ${generateExpression(expression.amount, level)}`;
        }
        case "DecreaseExpression": {
            return `${generateUpdateTarget(expression.variable, level)} -= ${generateExpression(expression.amount, level)}`;
        }
        case "PrefixIncrementExpression": {
            return `++${generateUpdateTarget(expression.variable, level)}`;
        }
        case "PrefixDecrementExpression": {
            return `--${generateUpdateTarget(expression.variable, level)}`;
        }
        case "LooseEqualityExpression": {
            return `${generateExpression(expression.left, level)} == ${generateExpression(expression.right, level)}`;
        }
        case "LooseInequalityExpression": {
            return `${generateExpression(expression.left, level)} != ${generateExpression(expression.right, level)}`;
        }
        case "ObjectMemberExpression": {
            const asyncPrefix = expression.isAsync ? "async " : "";
            const generatorMarker = expression.isGenerator ? "*" : "";
            const accessor =
                expression.memberKind === "method"
                    ? ""
                    : `${expression.memberKind} `;
            const typeParameters = expression.typeParameters?.length
                ? `<${expression.typeParameters.map(renderTypeParameter).join(", ")}>`
                : "";
            const returnType = expression.returnTypeAnnotation;
            return `${asyncPrefix}${accessor}${generatorMarker}${identifierOrString(expression.name)}${typeParameters}(${generateParameters(expression)})${returnType ? `: ${renderType(returnType)}` : ""} ${generateBlock(expression.body, level)}`;
        }
        case "NegationExpression": {
            return `!${generateExpression(expression.value, level)}`;
        }
        case "SpreadExpression": {
            return `...${generateExpression(expression.value, level)}`;
        }
        case "AssignmentExpression": {
            return generateAssignmentExpression(expression, level);
        }
        case "FunctionExpression":
        case "ArrowFunctionExpression": {
            const parameters = generateParameters(expression);
            const asyncPrefix = expression.isAsync ? "async " : "";
            const generatorMarker =
                expression.kind === "FunctionExpression" &&
                expression.isGenerator
                    ? "*"
                    : "";
            const typeParameters = expression.typeParameters?.length
                ? `<${expression.typeParameters.map(renderTypeParameter).join(", ")}>`
                : "";
            const returnType = expression.returnTypeAnnotation;
            const signature = `${typeParameters}(${parameters})${returnType ? `: ${renderType(returnType)}` : ""}`;
            if (expression.kind === "FunctionExpression") {
                return `${asyncPrefix}function${generatorMarker} ${expression.name ?? ""}${signature} ${generateBlock(expression.body, level)}`;
            }
            if (Array.isArray(expression.body)) {
                return `${asyncPrefix}${signature} => ${generateBlock(expression.body, 0)}`;
            }

            return `${asyncPrefix}${signature} => ${generateExpression(expression.body, level)}`;
        }
        case "ClassExpression": {
            return `(${generateClass(expression, level)})`;
        }
        case "ThisExpression": {
            return `this`;
        }
        case "SuperExpression": {
            return `super`;
        }
        case "ConditionalExpression": {
            return `${generateExpression(expression.condition, level)} ? ${generateExpression(expression.whenTrue, level)} : ${generateExpression(expression.whenFalse, level)}`;
        }
        case "AwaitExpression": {
            return `await ${generateExpression(expression.value, level)}`;
        }
        case "YieldExpression": {
            const value = expression.value
                ? ` ${generateExpression(expression.value, level)}`
                : "";
            const delegation = expression.isDelegated ? "*" : "";
            return `yield${delegation}${value}`;
        }
        case "NewExpression": {
            return `new ${generateExpression(expression.callee, level)}(${expression.arguments.map((argument) => generateExpression(argument, level)).join(", ")})`;
        }
        case "ImportExpression": {
            return `import(${generateExpression(expression.source, level)})`;
        }
        case "RegexExpression": {
            return expression.source;
        }
        case "NullExpression": {
            return `null`;
        }
        case "BooleanExpression": {
            return `${expression.value}`;
        }
        case "StringLiteralExpression": {
            const values = expression.values
                .map((value) => {
                    if (value.kind === "StringExpression") {
                        return escapeScriptEndTag(
                            value.value
                                .replaceAll("\\", "\\\\")
                                .replaceAll("`", "\\`")
                                .replaceAll("${", "\\${"),
                        );
                    }

                    return `\${${generateExpression(value, level)}}`;
                })
                .join("");

            return `\`${values}\``;
        }
        case "TaggedTemplateExpression": {
            return `${generateExpression(expression.tag, level)}${generateExpression(expression.template, level)}`;
        }
        case "CallExpression": {
            return `${generateExpression(expression.callee, level)}${expression.optional ? "?." : ""}(${expression.arguments.map((argument) => generateExpression(argument, level)).join(", ")})`;
        }
        case "CommaExpression": {
            return `${generateExpression(expression.left, level)}, ${generateExpression(expression.right, level)}`;
        }
        case "FunctionCallExpression": {
            return `${expression.functionName}${expression.optional ? "?." : ""}(${expression.arguments.map((argument) => generateExpression(argument, level)).join(", ")})`;
        }
        case "NameLookupExpression": {
            return expression.name;
        }
        case "ObjectPropertyExpression": {
            const parent = generateExpression(expression.object, level);
            switch (expression.property.kind) {
                case "NameLookupExpression": {
                    const name = identifierOrString(expression.property.name);
                    return name === expression.property.name
                        ? `${parent}${expression.optional ? "?." : "."}${name}`
                        : `${parent}${expression.optional ? "?." : ""}[${name}]`;
                }
                case "StringLiteralExpression": {
                    return `${parent}${expression.optional ? "?." : ""}[${generateExpression(expression.property, level)}]`;
                }
                default: {
                    return `${parent}[${generateExpression(expression.property, level)}]`;
                }
            }
        }
        case "ObjectMethodCallExpression": {
            const parent = generateExpression(expression.object, level);
            const args = expression.arguments
                .map((argument) => generateExpression(argument, level))
                .join(", ");
            const call = `${expression.optionalCall ? "?." : ""}(${args})`;

            switch (expression.method.kind) {
                case "NameLookupExpression": {
                    const name = identifierOrString(expression.method.name);
                    return name === expression.method.name
                        ? `${parent}${expression.optional ? "?." : "."}${name}${call}`
                        : `${parent}${expression.optional ? "?." : ""}[${name}]${call}`;
                }
                case "StringLiteralExpression": {
                    return `${parent}${expression.optional ? "?." : ""}[${generateExpression(expression.method, level)}]${call}`;
                }
                default: {
                    return `${parent}[${generateExpression(expression.method, level)}](${args})`;
                }
            }
        }
        case "ArrayAccessExpression": {
            return `${generateExpression(expression.array, level)}${expression.optional ? "?." : ""}[${generateExpression(expression.index, level)}]`;
        }
        case "AdditionExpression": {
            return `${generateExpression(expression.left, level)} + ${generateExpression(expression.right, level)}`;
        }
        case "SubtractionExpression": {
            return `${generateExpression(expression.left, level)} - ${generateExpression(expression.right, level)}`;
        }
        case "MultiplicationExpression": {
            return `${generateExpression(expression.left, level)} * ${generateExpression(expression.right, level)}`;
        }
        case "DivisionExpression": {
            return `${generateExpression(expression.left, level)} / ${generateExpression(expression.right, level)}`;
        }
        case "AndExpression": {
            return `${generateExpression(expression.left, level)} && ${generateExpression(expression.right, level)}`;
        }
        case "OrExpression": {
            return `${generateExpression(expression.left, level)} || ${generateExpression(expression.right, level)}`;
        }
    }
}

export function generateExpression(expression: Expression, level = 0): string {
    return (expression.typeScriptTypes ?? []).reduce(
        (generated, type) => {
            switch (type.kind) {
                case "as":
                    return `${generated} as ${renderType(type.type)}`;
                case "assertion":
                    return `<${renderType(type.type)}>${generated}`;
                case "satisfies":
                    return `${generated} satisfies ${renderType(type.type)}`;
                case "nonNull":
                    return `${generated}!`;
            }
        },
        generateExpressionContent(expression, level),
    );
}

function generateWithJsDoc(ast: Ast, level: number, generated: string): string {
    if (!("jsDoc" in ast) || ast.jsDoc.length === 0) return generated;
    return `${ast.jsDoc.map((comment) => indent(level, comment)).join("\n")}\n${generated}`;
}

export function generateAST(ast: Ast, level: number): string {
    return generateWithJsDoc(ast, level, generateAstContent(ast, level));
}

function generateVariableDeclarationList(
    ast: LetListStatement,
    level: number,
): string {
    const declarations: string[] = [];
    for (const [index, name] of ast.names.entries()) {
        const value = ast.initializers?.[index]?.value;
        if (!value) {
            declarations.push(name);
            continue;
        }

        declarations.push(`${name} = ${generateExpression(value)}`);
    }

    const declarationKind = ast.declarationKind ?? "let";
    return indent(level, `${declarationKind} ${declarations.join(", ")};`);
}

function generateAstContent(ast: Ast, level: number): string {
    switch (ast.kind) {
        case "LetStatement": {
            const typeAnnotation = ast.typeAnnotation
                ? `: ${renderType(ast.typeAnnotation)}`
                : "";
            return indent(
                level,
                `let ${ast.name}${typeAnnotation} = ${generateExpression(ast.value)};`,
            );
        }
        case "LetListStatement": {
            return generateVariableDeclarationList(ast, level);
        }
        case "DestructuringDeclaration": {
            return indent(
                level,
                `${ast.declarationKind} ${generateForDestructuringPattern(ast.pattern)} = ${generateExpression(ast.value)};`,
            );
        }
        case "BlockStatement": {
            return indent(level, generateBlock(ast.body, 0));
        }
        case "LabeledStatement": {
            const body =
                ast.body.length === 1
                    ? generateAST(ast.body[0], 0)
                    : generateBlock(ast.body, 0);
            return indent(level, `${ast.label}: ${body}`);
        }
        case "IfStatement": {
            if (
                !ast.elseBranch &&
                !ast.elseIf &&
                ast.thenBranch.length === 1 &&
                ast.thenBranch[0].kind === "ReturnStatement"
            ) {
                const onlyReturn = ast.thenBranch[0];
                if (onlyReturn.value === null) {
                    return indent(
                        level,
                        `if (${generateExpression(ast.condition)}) return;`,
                    );
                }

                return indent(
                    level,
                    `if (${generateExpression(ast.condition)}) return ${generateExpression(onlyReturn.value)};`,
                );
            }

            if (ast.elseIf) {
                return indent(
                    level,
                    `if (${generateExpression(ast.condition)}) ${generateBlock(ast.thenBranch, level)} else ${generateAST(ast.elseIf, 0)}`,
                );
            }

            if (ast.elseBranch) {
                return indent(
                    level,
                    `if (${generateExpression(ast.condition)}) ${generateBlock(ast.thenBranch, level)} else ${generateBlock(ast.elseBranch, level)}`,
                );
            }

            return indent(
                level,
                `if (${generateExpression(ast.condition)}) ${generateBlock(ast.thenBranch, level)}`,
            );
        }
        case "ForInOfLoop":
            return generateForInOfLoop(ast, level);
        case "ClassicForLoop": {
            return indent(
                level,
                `for (${generateForInit(ast.init)}; ${ast.condition ? generateExpression(ast.condition) : ""}; ${ast.increment ? generateExpression(ast.increment) : ""}) ${generateBlock(ast.body, level)}`,
            );
        }
        case "DoWhileLoop": {
            return indent(
                level,
                `do ${generateBlock(ast.body, level)} while (${generateExpression(ast.condition)});`,
            );
        }
        case "FunctionDeclaration": {
            const generatorMarker = ast.isGenerator ? "*" : "";
            if (ast.variableDeclarationKind) {
                const declarationType = ast.variableTypeAnnotation
                    ? `: ${renderType(ast.variableTypeAnnotation)}`
                    : "";
                const typeParameters = ast.typeParameters?.length
                    ? `<${ast.typeParameters.map(renderTypeParameter).join(", ")}>`
                    : "";
                const returnType = ast.returnTypeAnnotation
                    ? `: ${renderType(ast.returnTypeAnnotation)}`
                    : "";
                const parameters = `(${generateParameters(ast)})${returnType}`;
                const value = ast.variableIsArrowFunction
                    ? `${ast.isAsync ? "async " : ""}${typeParameters}${parameters} => ${generateBlock(ast.body, level)}`
                    : `${ast.isAsync ? "async " : ""}function${generatorMarker} ${ast.name}${typeParameters}${parameters} ${generateBlock(ast.body, level)}`;
                return indent(
                    level,
                    `${ast.variableDeclarationKind} ${ast.name}${declarationType} = ${value};`,
                );
            }
            const asyncPrefix = ast.isAsync ? "async " : "";
            const returnType = ast.returnTypeAnnotation;
            const typeParameters = ast.typeParameters?.length
                ? `<${ast.typeParameters.map(renderTypeParameter).join(", ")}>`
                : "";
            return indent(
                level,
                `${asyncPrefix}function${generatorMarker} ${ast.name}${typeParameters}(${generateParameters(ast)})${returnType ? `: ${renderType(returnType)}` : ""} ${generateBlock(ast.body, level)}`,
            );
        }
        case "ClassDeclaration": {
            return indent(level, generateClass(ast, level));
        }
        case "InterfaceDeclaration": {
            const typeParameters = ast.typeParameters.length
                ? `<${ast.typeParameters.map(renderTypeParameter).join(", ")}>`
                : "";
            const extendsPart =
                ast.extends.length > 0
                    ? ` extends ${ast.extends.map(renderType).join(", ")}`
                    : "";
            const members = ast.members
                .map((member) =>
                    indent(
                        level + 1,
                        `${member.readonly ? "readonly " : ""}${member.name}${member.optional ? "?" : ""}: ${renderType(member.type)};`,
                    ),
                )
                .join("\n");
            return indent(
                level,
                `interface ${ast.name}${typeParameters}${extendsPart} {${members ? `\n${members}\n${indent(level, "}")}` : "}"}`,
            );
        }
        case "TypeAliasDeclaration": {
            const typeParameters = ast.typeParameters.length
                ? `<${ast.typeParameters.map(renderTypeParameter).join(", ")}>`
                : "";
            return indent(
                level,
                `type ${ast.name}${typeParameters} = ${renderType(ast.type)};`,
            );
        }
        case "EnumDeclaration": {
            const constPrefix = ast.isConst ? "const " : "";
            const members = ast.members.map((member) =>
                member.initializer === null
                    ? member.name
                    : `${member.name} = ${member.initializer}`,
            );
            return indent(
                level,
                `${constPrefix}enum ${ast.name} { ${members.join(", ")} }`,
            );
        }
        case "TypeScriptClassMember": {
            return indent(level, ast.source);
        }
        case "DecoratedDeclaration": {
            const decorators = ast.decorators
                .map((decorator) => indent(level, decorator))
                .join("\n");
            return `${decorators}\n${generateAST(ast.declaration, level)}`;
        }
        case "ConstStatement": {
            const typeAnnotation = ast.typeAnnotation
                ? `: ${renderType(ast.typeAnnotation)}`
                : "";
            return indent(
                level,
                `const ${ast.name}${typeAnnotation} = ${generateExpression(ast.value)};`,
            );
        }
        case "ReturnStatement": {
            if (ast.value === null) {
                return indent(level, `return;`);
            }

            return indent(level, `return ${generateExpression(ast.value)};`);
        }
        case "ContinueStatement": {
            return indent(
                level,
                `continue${ast.label ? ` ${ast.label}` : ""};`,
            );
        }
        case "BreakStatement": {
            return indent(level, `break${ast.label ? ` ${ast.label}` : ""};`);
        }
        case "ThrowStatement": {
            return indent(level, `throw ${generateExpression(ast.value)};`);
        }
        case "TryCatchStatement": {
            return indent(
                level,
                `try ${generateBlock(ast.tryBlock, level)} catch (${ast.catchParameter}) ${generateBlock(ast.catchBlock, level)}`,
            );
        }
        case "TryFinallyStatement": {
            const catchPart = ast.catchBlock
                ? ` catch${ast.catchParameter === null ? "" : ` (${ast.catchParameter})`} ${generateBlock(ast.catchBlock, level)}`
                : "";
            return indent(
                level,
                `try ${generateBlock(ast.tryBlock, level)}${catchPart} finally ${generateBlock(ast.finallyBlock, level)}`,
            );
        }
        case "ImportNamespaceStatement": {
            return indent(
                level,
                `import * as ${ast.name} from "${ast.source}";`,
            );
        }
        case "ImportStatement": {
            if (ast.defaultImport === null && ast.namedImports.length === 0) {
                return indent(level, `import "${ast.source}";`);
            }

            const defaultPart = ast.defaultImport ?? "";
            const namedPart =
                ast.namedImports.length > 0
                    ? `{ ${ast.namedImports.join(", ")} }`
                    : "";
            const separator =
                defaultPart.length > 0 && namedPart.length > 0 ? ", " : "";

            return indent(
                level,
                `import ${defaultPart}${separator}${namedPart} from "${ast.source}";`,
            );
        }
        case "ExportDeclarationStatement": {
            return indent(level, `export ${generateAST(ast.declaration, 0)}`);
        }
        case "ExportNamedStatement": {
            return indent(level, `export { ${ast.names.join(", ")} };`);
        }
        case "ExportFromStatement": {
            const names = ast.names ? `{ ${ast.names.join(", ")} }` : "*";
            return indent(level, `export ${names} from "${ast.source}";`);
        }
        case "ExportDefaultStatement": {
            if (isExpression(ast.value)) {
                return indent(
                    level,
                    `export default ${generateExpression(ast.value)};`,
                );
            }

            return indent(level, `export default ${generateAST(ast.value, 0)}`);
        }
        case "LineTerminatedExpression": {
            if (
                ast.expressions.length === 1 &&
                ast.expressions[0].kind === "IncreaseExpression"
            ) {
                const expression = ast.expressions[0];
                const amount = generateExpression(expression.amount);
                const variable = generateUpdateTarget(expression.variable);
                const line = `${variable} += ${amount};`;

                if (
                    line.length > 90 ||
                    additionExpressionTermCount(expression.amount) >= 4
                ) {
                    return indent(level, `${variable} +=\n    ${amount};`);
                }
            }

            return indent(
                level,
                `${ast.expressions.map(generateStatementExpression).join(" \n")};`,
            );
        }
    }
}

function generateProgramContent(program: Program): string {
    return program
        .map((node) => {
            if (isExpression(node)) {
                const generated = generateStatementExpression(node);
                return shouldTerminateTopLevelExpression(node)
                    ? `${generated};`
                    : generated;
            }
            return generateAST(node, 0);
        })
        .filter((generated) => generated.length > 0)
        .join("\n\n");
}

export function generateTypeScriptProgram(program: Program): string {
    return generateProgramContent(prepareProgramForTypeScript(program));
}

export function generateProgram(program: Program): string {
    const javascriptProgram = prepareProgramForJavaScript(program);
    const generated = generateProgramContent(javascriptProgram);

    if (!requiresTranspile(javascriptProgram)) {
        return generated;
    }

    return transpileProgram(generated);
}
