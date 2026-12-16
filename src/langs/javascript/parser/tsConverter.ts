import ts from "typescript";
import type { Result } from "../../types.ts";
import type {
    ArrayAccessExpression,
    AssignmentExpression,
    AssignmentTarget,
    Ast,
    BitwiseExpression,
    BitwiseOperator,
    ChainableExpression,
    ClassDeclaration,
    ClassExpression,
    ClassicForLoop,
    ClassicForLoopInit,
    ConstStatement,
    DecoratedDeclaration,
    DestructuringDeclaration,
    EnumDeclaration,
    ExportDeclarationStatement,
    Expression,
    ForArrayPatternElement,
    ForDestructuringBinding,
    ForDestructuringElement,
    ForDestructuringPattern,
    ForDestructuringProperty,
    ForDestructuringTarget,
    ForInOfLoop,
    ForLoopBinding,
    FunctionDeclaration,
    IfStatement,
    InterfaceDeclaration,
    LabeledStatement,
    LetListStatement,
    LetStatement,
    ObjectPropertyExpression,
    Program,
    StringLiteralExpression,
    TypeAliasDeclaration,
} from "../types.ts";
import { isExpression } from "../types.ts";
import { isTypeSyntaxExpression } from "../typeSyntax.ts";
import {
    genericParameterContextFromSyntax,
    renameTypeReferencesInSource,
    returnTypeFromChecker,
    typeFromCheckerAtLocation,
    typeFromExpressionWithTypeArguments,
    typeFromSyntax,
    typePropertiesFromSyntax,
    type GenericBindings,
} from "../typeSystem.ts";

type Ctx = {
    sourceFile: ts.SourceFile;
    typeChecker?: ts.TypeChecker;
    inferTypes: boolean;
    insideFunction: boolean;
    insideForLoop: boolean;
    labels: Map<string, boolean>;
    whileCounter: { value: number };
    preserveUndefined?: boolean;
};

function rootCtx(
    sourceFile: ts.SourceFile,
    typeChecker: ts.TypeChecker | undefined,
    inferTypes: boolean,
): Ctx {
    return {
        sourceFile,
        typeChecker,
        inferTypes,
        insideFunction: false,
        insideForLoop: false,
        labels: new Map(),
        whileCounter: { value: 0 },
    };
}

function withFunction(ctx: Ctx): Ctx {
    return {
        ...ctx,
        insideFunction: true,
        insideForLoop: false,
        labels: new Map(),
    };
}

function withLoop(ctx: Ctx): Ctx {
    return { ...ctx, insideForLoop: true };
}

function sourceType(
    node: ts.TypeNode | undefined,
    bindings: GenericBindings = new Map(),
) {
    return node ? typeFromSyntax(node, bindings) : undefined;
}

function inferredType(node: ts.Node, ctx: Ctx) {
    if (!ctx.inferTypes || !ctx.typeChecker) return undefined;
    return typeFromCheckerAtLocation(node, ctx.typeChecker);
}

function withNodeTypeInfo<T extends Ast | Expression>(
    value: T,
    node: ts.Node,
    ctx: Ctx,
): T {
    if ("inferredType" in value && value.inferredType !== undefined) {
        return value;
    }
    const type = inferredType(node, ctx);
    return type === undefined ? value : { ...value, inferredType: type };
}

function parameterTypes(
    parameters: readonly ts.ParameterDeclaration[],
    ctx: Ctx,
    bindings: GenericBindings = new Map(),
) {
    const annotations = parameters.map(
        (parameter) => sourceType(parameter.type, bindings) ?? null,
    );
    const inferred = ctx.inferTypes
        ? parameters.map((parameter) => inferredType(parameter, ctx) ?? null)
        : undefined;
    const restParameterIndex = parameters.findIndex(
        (parameter) => parameter.dotDotDotToken !== undefined,
    );
    return {
        ...(restParameterIndex >= 0 ? { restParameterIndex } : {}),
        ...(annotations.some((annotation) => annotation !== null)
            ? { parameterTypeAnnotations: annotations }
            : {}),
        ...(inferred ? { parameterInferredTypes: inferred } : {}),
    };
}

function functionTypes(
    node:
        | ts.FunctionDeclaration
        | ts.FunctionExpression
        | ts.ArrowFunction
        | ts.MethodDeclaration
        | ts.ConstructorDeclaration
        | ts.GetAccessorDeclaration
        | ts.SetAccessorDeclaration,
    ctx: Ctx,
    parentBindings: GenericBindings = new Map(),
) {
    const checker = ctx.typeChecker;
    const signature = checker?.getSignatureFromDeclaration(node);
    const returnInferredType =
        ctx.inferTypes && checker && signature
            ? returnTypeFromChecker(signature, checker, node)
            : undefined;
    const genericContext = genericParameterContextFromSyntax(
        node.typeParameters,
        parentBindings,
    );
    return {
        ...parameterTypes(node.parameters, ctx, genericContext.bindings),
        ...(sourceType(node.type, genericContext.bindings)
            ? {
                  returnTypeAnnotation: sourceType(
                      node.type,
                      genericContext.bindings,
                  ),
              }
            : {}),
        ...(returnInferredType ? { returnInferredType } : {}),
        ...(genericContext.typeParameters.length > 0
            ? { typeParameters: genericContext.typeParameters }
            : {}),
    };
}

function withJsDoc<ast extends Ast>(value: ast, node: ts.Node, ctx: Ctx): ast {
    const text = ctx.sourceFile.text;
    const ranges = (ts.getLeadingCommentRanges(text, node.pos) ?? []).filter(
        ({ pos, end }) => {
            return (
                text.startsWith("/**", pos) && text.slice(pos, end) !== "/**/"
            );
        },
    );

    if (ranges.length === 0) return value;

    const jsDoc = ranges.map(({ pos, end }) => {
        const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
        const prefix = text.slice(lineStart, pos);
        const indentation = /^\s*$/.test(prefix) ? prefix : "";

        return text
            .slice(pos, end)
            .split("\n")
            .map((line, index) =>
                index > 0 && line.startsWith(indentation)
                    ? line.slice(indentation.length)
                    : line,
            )
            .join("\n");
    });
    return { ...value, jsDoc };
}

function fail(message: string): never {
    throw new Error(message);
}

class ConversionError extends Error {
    readonly position: number;
    readonly title: string;
    readonly hint: string;
    readonly suggestion: string | null;

    constructor(
        message: string,
        position: number,
        title: string,
        hint: string,
        suggestion: string | null,
    ) {
        super(message);
        this.position = position;
        this.title = title;
        this.hint = hint;
        this.suggestion = suggestion;
    }
}

function formatLocatedError(
    message: string,
    position: number,
    input: string,
    title: string,
    hint: string,
    suggestion: string | null,
): string {
    const boundedPosition = Math.max(0, Math.min(position, input.length));
    const lines = input.split(/\r?\n/);
    const beforePosition = input.slice(0, boundedPosition);
    const line = beforePosition.split(/\r?\n/).length - 1;
    const column = boundedPosition - (beforePosition.lastIndexOf("\n") + 1);
    const lineText = lines[line] ?? "";
    return [
        title,
        "",
        `Problem: ${message}`,
        `Hint: ${hint}`,
        ...(suggestion === null ? [] : [`Suggestion: ${suggestion}`]),
        "",
        `At line ${line + 1}, column ${column + 1}:`,
        lineText,
        `${" ".repeat(column)}^`,
    ].join("\n");
}

function modifierNamed(node: ts.HasModifiers, kind: ts.SyntaxKind): boolean {
    return (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

function bindingName(name: ts.BindingName): string {
    if (ts.isIdentifier(name)) return name.text;
    fail("Destructuring bindings are not supported in this JavaScript subset.");
}

type ConvertedParameters = { names: string[]; prelude: Ast[] };

function nextTempName(prefix: string, ctx: Ctx): string {
    const name = `${prefix}_${ctx.whileCounter.value}`;
    ctx.whileCounter.value += 1;
    return name;
}

function createVariableBindingDeclaration(
    name: string,
    value: Expression,
    declarationKind: "let" | "const",
): ConstStatement | LetStatement {
    if (declarationKind === "const") {
        return { kind: "ConstStatement", jsDoc: [], name, value };
    }

    return { kind: "LetStatement", jsDoc: [], name, value };
}

function appendVariableDeclaration(
    declarations: Ast[],
    declaration: Ast,
    shouldExport: boolean,
): void {
    if (!shouldExport) {
        declarations.push(declaration);
        return;
    }

    declarations.push(createExportDeclaration(declaration));
}

function hasObjectRestElement(
    pattern: ts.ArrayBindingPattern | ts.ObjectBindingPattern,
): boolean {
    return pattern.elements.some((element) => {
        if (ts.isOmittedExpression(element)) return false;
        if (element.dotDotDotToken && ts.isObjectBindingPattern(pattern)) {
            return true;
        }
        return (
            !ts.isIdentifier(element.name) &&
            hasObjectRestElement(element.name)
        );
    });
}

// Desugars simple patterns into one declaration per bound name.
function bindingPatternStatements(
    pattern: ts.ArrayBindingPattern | ts.ObjectBindingPattern,
    source: ChainableExpression,
    declarationKind: "let" | "const" | "var",
    ctx: Ctx,
    shouldExport: boolean,
): Ast[] {
    const out: Ast[] = [];
    if (hasObjectRestElement(pattern)) {
        const declaration: DestructuringDeclaration = {
            kind: "DestructuringDeclaration",
            declarationKind,
            pattern: convertForBindingPattern(pattern, ctx),
            value: source,
        };
        appendVariableDeclaration(out, declaration, shouldExport);
        return out;
    }

    const simpleDeclarationKind =
        declarationKind === "var" ? "let" : declarationKind;
    const elements: readonly ts.ArrayBindingElement[] = pattern.elements;
    elements.forEach((element, index) => {
        if (ts.isOmittedExpression(element)) return;
        if (element.dotDotDotToken && !ts.isArrayBindingPattern(pattern)) {
            fail(
                "Object rest elements are not supported in this JavaScript subset.",
            );
        }

        let value: Expression;
        if (ts.isArrayBindingPattern(pattern)) {
            value = element.dotDotDotToken
                ? {
                      kind: "ObjectMethodCallExpression",
                      object: source,
                      method: { kind: "NameLookupExpression", name: "slice" },
                      arguments: [{ kind: "NumberExpression", value: index }],
                  }
                : {
                      kind: "ArrayAccessExpression",
                      array: source,
                      index: { kind: "NumberExpression", value: index },
                  };
        } else {
            const key = element.propertyName ?? element.name;
            if (!ts.isIdentifier(key) && !ts.isStringLiteral(key)) {
                fail("Unsupported destructuring key.");
            }
            value = {
                kind: "ObjectPropertyExpression",
                object: source,
                property: { kind: "NameLookupExpression", name: key.text },
            };
        }

        if (element.initializer) {
            value = {
                kind: "NullishCoalescingExpression",
                left: value,
                right: convertExpression(element.initializer, ctx),
            };
        }

        const nestedPattern = element.name;
        if (ts.isIdentifier(nestedPattern)) {
            appendVariableDeclaration(
                out,
                createVariableBindingDeclaration(
                    nestedPattern.text,
                    value,
                    simpleDeclarationKind,
                ),
                shouldExport,
            );
            return;
        }

        const nestedSource = createNestedDestructuringSource(
            value,
            element.initializer !== undefined,
            out,
            ctx,
        );
        out.push(
            ...bindingPatternStatements(
                nestedPattern,
                nestedSource,
                simpleDeclarationKind,
                ctx,
                shouldExport,
            ),
        );
    });
    return out;
}

function createNestedDestructuringSource(
    value: Expression,
    hasDefaultInitializer: boolean,
    declarations: Ast[],
    ctx: Ctx,
): ChainableExpression {
    if (!hasDefaultInitializer) return asChainable(value);

    // The defaulted value must be available as a chainable source for nesting.
    const temp = nextTempName("__destructure", ctx);
    declarations.push({
        kind: "ConstStatement",
        jsDoc: [],
        name: temp,
        value,
    });
    return { kind: "NameLookupExpression", name: temp };
}

function convertParameters(
    parameters: readonly ts.ParameterDeclaration[],
    ctx: Ctx,
): ConvertedParameters {
    const prelude: Ast[] = [];
    const names = parameters.map((parameter) => {
        if (ts.isIdentifier(parameter.name) && !parameter.initializer) {
            return parameter.name.text;
        }
        const name = nextTempName("__param", ctx);
        const source: Expression = parameter.initializer
            ? {
                  kind: "NullishCoalescingExpression",
                  left: { kind: "NameLookupExpression", name },
                  right: convertExpression(parameter.initializer, ctx),
              }
            : { kind: "NameLookupExpression", name };

        if (ts.isIdentifier(parameter.name)) {
            prelude.push({
                kind: "ConstStatement",
                jsDoc: [],
                name: parameter.name.text,
                value: source,
            });
            return name;
        }

        let patternSource: ChainableExpression = {
            kind: "NameLookupExpression",
            name,
        };
        if (parameter.initializer) {
            const temp = nextTempName("__destructure", ctx);
            prelude.push({
                kind: "ConstStatement",
                jsDoc: [],
                name: temp,
                value: source,
            });
            patternSource = { kind: "NameLookupExpression", name: temp };
        }
        prelude.push(
            ...bindingPatternStatements(
                parameter.name,
                patternSource,
                "const",
                ctx,
                false,
            ),
        );
        return name;
    });
    return { names, prelude };
}

function convertDestructuringDeclaration(
    declaration: ts.VariableDeclaration,
    declarationKind: "let" | "const" | "var",
    ctx: Ctx,
    shouldExport: boolean,
): Ast[] {
    if (!declaration.initializer) {
        fail("Expected an initializer for this declaration.");
    }
    const pattern = declaration.name;
    if (ts.isIdentifier(pattern)) {
        fail("Expected a destructuring binding.");
    }
    const temp = nextTempName("__destructure", ctx);
    return [
        {
            kind: "ConstStatement",
            jsDoc: [],
            name: temp,
            value: convertExpression(declaration.initializer, ctx),
        },
        ...bindingPatternStatements(
            pattern,
            { kind: "NameLookupExpression", name: temp },
            declarationKind,
            ctx,
            shouldExport,
        ),
    ];
}

function convertUninitializedVariableDeclaration(
    name: string,
    declaration: ts.VariableDeclaration,
    declarationList: ts.VariableDeclarationList,
    ctx: Ctx,
): LetListStatement {
    const result: LetListStatement = {
        kind: "LetListStatement",
        jsDoc: [],
        names: [name],
    };
    if ((declarationList.flags & ts.NodeFlags.BlockScoped) === 0) {
        result.declarationKind = "var";
    }

    const annotation = sourceType(declaration.type);
    if (annotation) result.typeAnnotations = [annotation];

    return withNodeTypeInfo(result, declaration, ctx);
}

function convertVariableDeclarationInDestructuringList(
    declaration: ts.VariableDeclaration,
    declarationList: ts.VariableDeclarationList,
    declarationKind: "let" | "const" | "var",
    ctx: Ctx,
    shouldExport: boolean,
): Ast[] {
    if (!ts.isIdentifier(declaration.name)) {
        return convertDestructuringDeclaration(
            declaration,
            declarationKind,
            ctx,
            shouldExport,
        );
    }

    let converted: Ast;
    if (declaration.initializer) {
        converted = convertInitializedVariableDeclaration(
            declaration,
            declarationKind === "const",
            ctx,
        );
    } else {
        converted = convertUninitializedVariableDeclaration(
            declaration.name.text,
            declaration,
            declarationList,
            ctx,
        );
    }

    const result: Ast[] = [];
    appendVariableDeclaration(result, converted, shouldExport);
    return result;
}

function convertDestructuringVariableStatement(
    node: ts.VariableStatement,
    ctx: Ctx,
    shouldExport: boolean,
): Ast[] {
    const list = node.declarationList;
    let declarationKind: "let" | "const" | "var" = "let";
    if ((list.flags & ts.NodeFlags.Const) !== 0) {
        declarationKind = "const";
    } else if ((list.flags & ts.NodeFlags.BlockScoped) === 0) {
        declarationKind = "var";
    }

    const declarations: Ast[] = [];
    for (const declaration of list.declarations) {
        declarations.push(
            ...convertVariableDeclarationInDestructuringList(
                declaration,
                list,
                declarationKind,
                ctx,
                shouldExport,
            ),
        );
    }

    return declarations;
}

function hasDestructuringBinding(node: ts.VariableStatement): boolean {
    return node.declarationList.declarations.some(
        (declaration) => !ts.isIdentifier(declaration.name),
    );
}

function convertFunctionBody(
    body: ts.ConciseBody,
    prelude: Ast[],
    ctx: Ctx,
): Ast[] {
    const functionCtx = withFunction(ctx);
    if (ts.isBlock(body)) {
        return [...prelude, ...convertStatements(body.statements, functionCtx)];
    }

    // expression-bodied arrow function, wrapped as a synthetic `result` binding
    return [
        ...prelude,
        {
            kind: "LetStatement",
            jsDoc: [],
            name: "result",
            value: convertExpression(body, functionCtx),
        },
    ];
}

function convertClassBody(
    members: readonly ts.ClassElement[],
    ctx: Ctx,
    bindings: GenericBindings,
): Ast[] {
    const out: Ast[] = [];
    for (const member of members) {
        if (
            ts.isConstructorDeclaration(member) ||
            ts.isMethodDeclaration(member)
        ) {
            const modifiers = ts.canHaveModifiers(member)
                ? (ts.getModifiers(member) ?? [])
                : [];
            if (
                decoratorsOf(member).length > 0 ||
                member.parameters.some(
                    (parameter) =>
                        decoratorsOf(parameter).length > 0 ||
                        (ts.canHaveModifiers(parameter) &&
                            (ts.getModifiers(parameter)?.length ?? 0) > 0),
                ) ||
                modifiers.some(
                    (modifier) => modifier.kind !== ts.SyntaxKind.AsyncKeyword,
                )
            ) {
                const memberBindings = ts.isMethodDeclaration(member)
                    ? genericParameterContextFromSyntax(
                          member.typeParameters,
                          bindings,
                      ).bindings
                    : bindings;
                out.push(
                    withJsDoc(
                        {
                            kind: "TypeScriptClassMember",
                            jsDoc: [],
                            source: renameTypeReferencesInSource(
                                member,
                                memberBindings,
                            ),
                        },
                        member,
                        ctx,
                    ),
                );
                continue;
            }

            const name = ts.isConstructorDeclaration(member)
                ? "constructor"
                : member.name.getText();
            const isAsync = modifierNamed(member, ts.SyntaxKind.AsyncKeyword);
            const body = member.body
                ? convertStatements(member.body.statements, withFunction(ctx))
                : [];
            const parameters = convertParameters(member.parameters, ctx);
            out.push(
                withJsDoc(
                    {
                        kind: "FunctionDeclaration",
                        jsDoc: [],
                        isAsync,
                        ...(ts.isMethodDeclaration(member) &&
                        member.asteriskToken
                            ? { isGenerator: true }
                            : {}),
                        name,
                        parameters: parameters.names,
                        ...functionTypes(member, ctx, bindings),
                        body: [...parameters.prelude, ...body],
                    },
                    member,
                    ctx,
                ),
            );
            continue;
        }

        out.push(
            withJsDoc(
                {
                    kind: "TypeScriptClassMember",
                    jsDoc: [],
                    source: renameTypeReferencesInSource(member, bindings),
                },
                member,
                ctx,
            ),
        );
    }
    return out;
}

function arrowOrFunctionToDeclaration(
    name: string,
    fn: ts.ArrowFunction | ts.FunctionExpression,
    ctx: Ctx,
): FunctionDeclaration {
    const isAsync = modifierNamed(fn, ts.SyntaxKind.AsyncKeyword);
    const parameters = convertParameters(fn.parameters, ctx);
    return {
        kind: "FunctionDeclaration",
        jsDoc: [],
        isAsync,
        ...(ts.isFunctionExpression(fn) && fn.asteriskToken
            ? { isGenerator: true }
            : {}),
        name,
        parameters: parameters.names,
        ...functionTypes(fn, ctx),
        body: convertFunctionBody(fn.body, parameters.prelude, ctx),
    };
}

function convertVariableDeclarationList(
    list: ts.VariableDeclarationList,
    ctx: Ctx,
): LetListStatement {
    const result: LetListStatement = {
        kind: "LetListStatement",
        jsDoc: [],
        names: [],
    };
    const initializers: NonNullable<LetListStatement["initializers"]> = [];
    const typeAnnotations: NonNullable<LetListStatement["typeAnnotations"]> =
        [];
    let hasInitializer = false;
    let hasTypeAnnotation = false;

    if ((list.flags & ts.NodeFlags.Const) !== 0) {
        result.declarationKind = "const";
    } else if ((list.flags & ts.NodeFlags.Let) === 0) {
        result.declarationKind = "var";
    }

    for (const declaration of list.declarations) {
        result.names.push(bindingName(declaration.name));

        if (declaration.initializer) {
            hasInitializer = true;
            initializers.push({
                value: convertExpression(declaration.initializer, ctx),
            });
        } else {
            initializers.push({});
        }

        if (declaration.type) hasTypeAnnotation = true;
        typeAnnotations.push(sourceType(declaration.type) ?? null);
    }

    if (hasInitializer) result.initializers = initializers;
    if (hasTypeAnnotation) result.typeAnnotations = typeAnnotations;

    return withNodeTypeInfo(result, list.declarations[0], ctx);
}

function convertInitializedVariableDeclaration(
    declaration: ts.VariableDeclaration,
    isConst: boolean,
    ctx: Ctx,
): Ast {
    const name = bindingName(declaration.name);
    const initializer = declaration.initializer;
    if (!initializer) {
        fail("Expected an initializer for this declaration.");
    }

    const typeAnnotation = sourceType(declaration.type);

    if (
        ts.isArrowFunction(initializer) ||
        ts.isFunctionExpression(initializer)
    ) {
        const result = arrowOrFunctionToDeclaration(name, initializer, ctx);
        if (typeAnnotation) {
            result.variableDeclarationKind = "let";
            if (isConst) result.variableDeclarationKind = "const";
            result.variableIsArrowFunction = ts.isArrowFunction(initializer);
            result.variableTypeAnnotation = typeAnnotation;
        }
        return withNodeTypeInfo(result, declaration, ctx);
    }

    const value = convertExpression(initializer, ctx);
    if (isConst) {
        const result: ConstStatement = {
            kind: "ConstStatement",
            jsDoc: [],
            name,
            value,
        };
        if (typeAnnotation) result.typeAnnotation = typeAnnotation;
        return withNodeTypeInfo(result, declaration, ctx);
    }

    const result: LetStatement = {
        kind: "LetStatement",
        jsDoc: [],
        name,
        value,
    };
    if (typeAnnotation) result.typeAnnotation = typeAnnotation;
    return withNodeTypeInfo(result, declaration, ctx);
}

function convertVariableStatement(node: ts.VariableStatement, ctx: Ctx): Ast {
    const list = node.declarationList;
    if (list.declarations.length > 1 || !list.declarations[0].initializer) {
        return convertVariableDeclarationList(list, ctx);
    }

    const isConst = (list.flags & ts.NodeFlags.Const) !== 0;
    return convertInitializedVariableDeclaration(
        list.declarations[0],
        isConst,
        ctx,
    );
}

function convertIf(node: ts.IfStatement, ctx: Ctx): IfStatement {
    const thenBranch = convertBlockOrSingle(node.thenStatement, ctx);
    const result: IfStatement = {
        kind: "IfStatement",
        condition: convertExpression(node.expression, ctx),
        thenBranch,
    };

    if (!node.elseStatement) {
        return result;
    }

    if (ts.isIfStatement(node.elseStatement)) {
        return { ...result, elseIf: convertIf(node.elseStatement, ctx) };
    }

    return {
        ...result,
        elseBranch: convertBlockOrSingle(node.elseStatement, ctx),
    };
}

function convertBlockOrSingle(node: ts.Statement, ctx: Ctx): Ast[] {
    if (ts.isBlock(node)) {
        return convertStatements(node.statements, ctx);
    }
    return convertStatements([node], ctx);
}

function convertClassicForInit(
    initializer: ts.VariableDeclarationList,
    ctx: Ctx,
): ClassicForLoop["init"] {
    const declarations = initializer.declarations;
    if (declarations.length === 0) {
        fail("`for` loop initializer must declare at least one variable.");
    }

    if (declarations.length === 1 && declarations[0].initializer) {
        const convertedInit = convertVariableStatement(
            ts.factory.createVariableStatement(undefined, initializer),
            ctx,
        );
        if (
            convertedInit.kind !== "LetStatement" &&
            convertedInit.kind !== "ConstStatement"
        ) {
            fail("`for` loop initializer must be a variable declaration.");
        }
        return convertedInit;
    }

    const declarationKind =
        (initializer.flags & ts.NodeFlags.Const) !== 0 ? "const" : "let";
    return {
        kind: "ForLoopInit",
        declarationKind,
        declarations: declarations.map((declaration) =>
            convertClassicForInitDeclaration(declaration, ctx),
        ),
    };
}

function convertClassicForInitDeclaration(
    declaration: ts.VariableDeclaration,
    ctx: Ctx,
): ClassicForLoopInit["declarations"][number] {
    const name = bindingName(declaration.name);
    const typeAnnotation = sourceType(declaration.type);
    return {
        name,
        ...(declaration.initializer
            ? { value: convertExpression(declaration.initializer, ctx) }
            : {}),
        ...(typeAnnotation ? { typeAnnotation } : {}),
    };
}

function convertClassicFor(node: ts.ForStatement, ctx: Ctx): Ast {
    const loopCtx = withLoop(ctx);
    return {
        kind: "ClassicForLoop",
        init: node.initializer
            ? ts.isVariableDeclarationList(node.initializer)
                ? convertClassicForInit(node.initializer, ctx)
                : convertExpression(node.initializer, ctx)
            : null,
        condition: node.condition
            ? convertExpression(node.condition, loopCtx)
            : null,
        increment: node.incrementor
            ? convertExpression(node.incrementor, loopCtx)
            : null,
        body: convertBlockOrSingle(node.statement, loopCtx),
    };
}

function convertForInOfAssignmentTarget(
    initializer: ts.Expression,
    ctx: Ctx,
): ForDestructuringTarget {
    if (ts.isArrayLiteralExpression(initializer)) {
        return {
            kind: "ForArrayPattern",
            elements: initializer.elements.map((element) =>
                convertForAssignmentArrayElement(element, ctx),
            ),
        };
    }
    if (ts.isObjectLiteralExpression(initializer)) {
        return {
            kind: "ForObjectPattern",
            properties: initializer.properties.map((property) =>
                convertForAssignmentProperty(property, ctx),
            ),
        };
    }
    if (ts.isIdentifier(initializer)) {
        return { kind: "NameLookupExpression", name: initializer.text };
    }

    return assignmentTarget(convertExpression(initializer, ctx));
}

function convertForAssignmentArrayElement(
    element: ts.Expression,
    ctx: Ctx,
): ForArrayPatternElement {
    if (ts.isOmittedExpression(element)) return { kind: "ForArrayHole" };
    return convertForAssignmentElement(element, ctx);
}

function convertForAssignmentElement(
    node: ts.Expression,
    ctx: Ctx,
): ForDestructuringElement {
    if (ts.isSpreadElement(node)) {
        return {
            target: convertForInOfAssignmentTarget(node.expression, ctx),
            rest: true,
        };
    }
    if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
        const value = convertExpression(node.right, ctx);
        return {
            target: convertForInOfAssignmentTarget(node.left, ctx),
            defaultValue: preserveAssignmentValueParentheses(node.right, value),
        };
    }
    return { target: convertForInOfAssignmentTarget(node, ctx) };
}

function convertForPatternKey(
    name: ts.PropertyName,
    ctx: Ctx,
): string | Expression {
    if (ts.isComputedPropertyName(name)) {
        return convertExpression(name.expression, ctx);
    }
    return name.getText(ctx.sourceFile);
}

function convertForAssignmentProperty(
    property: ts.ObjectLiteralElementLike,
    ctx: Ctx,
): ForDestructuringProperty {
    if (ts.isSpreadAssignment(property)) {
        return {
            key: null,
            element: {
                target: convertForInOfAssignmentTarget(
                    property.expression,
                    ctx,
                ),
                rest: true,
            },
        };
    }
    if (ts.isShorthandPropertyAssignment(property)) {
        const element: ForDestructuringElement = {
            target: { kind: "NameLookupExpression", name: property.name.text },
        };
        if (property.objectAssignmentInitializer) {
            const value = convertExpression(
                property.objectAssignmentInitializer,
                ctx,
            );
            element.defaultValue = preserveAssignmentValueParentheses(
                property.objectAssignmentInitializer,
                value,
            );
        }
        return { key: property.name.getText(ctx.sourceFile), element };
    }
    if (!ts.isPropertyAssignment(property)) {
        fail("Unsupported destructuring assignment property.");
    }
    return {
        key: convertForPatternKey(property.name, ctx),
        element: convertForAssignmentElement(property.initializer, ctx),
    };
}

function convertForBindingElement(
    element: ts.BindingElement,
    ctx: Ctx,
): ForDestructuringElement {
    const target = convertForBindingTarget(element.name, ctx);
    const result: ForDestructuringElement = { target };
    if (element.dotDotDotToken) result.rest = true;
    if (element.initializer) {
        const value = convertExpression(element.initializer, ctx);
        result.defaultValue = preserveAssignmentValueParentheses(
            element.initializer,
            value,
        );
    }
    return result;
}

function convertForBindingProperty(
    element: ts.BindingElement,
    ctx: Ctx,
): ForDestructuringProperty {
    if (element.dotDotDotToken) {
        return {
            key: null,
            element: convertForBindingElement(element, ctx),
        };
    }
    const key = element.propertyName ?? element.name;
    if (ts.isArrayBindingPattern(key) || ts.isObjectBindingPattern(key)) {
        fail("Destructuring property requires a key.");
    }
    return {
        key: convertForPatternKey(key, ctx),
        element: convertForBindingElement(element, ctx),
    };
}

function convertForBindingTarget(
    name: ts.BindingName,
    ctx: Ctx,
): ForDestructuringTarget {
    if (ts.isIdentifier(name)) {
        return { kind: "NameLookupExpression", name: name.text };
    }
    return convertForBindingPattern(name, ctx);
}

function convertForBindingArrayElement(
    element: ts.ArrayBindingElement,
    ctx: Ctx,
): ForArrayPatternElement {
    if (ts.isOmittedExpression(element)) return { kind: "ForArrayHole" };
    return convertForBindingElement(element, ctx);
}

function convertForBindingPattern(
    pattern: ts.ArrayBindingPattern | ts.ObjectBindingPattern,
    ctx: Ctx,
): ForDestructuringPattern {
    if (ts.isArrayBindingPattern(pattern)) {
        return {
            kind: "ForArrayPattern",
            elements: pattern.elements.map((element) =>
                convertForBindingArrayElement(element, ctx),
            ),
        };
    }
    return {
        kind: "ForObjectPattern",
        properties: pattern.elements.map((element) =>
            convertForBindingProperty(element, ctx),
        ),
    };
}

function forLoopDeclarationKind(
    initializer: ts.VariableDeclarationList,
): ForLoopBinding["declarationKind"] {
    if ((initializer.flags & ts.NodeFlags.Const) !== 0) return "const";
    return "let";
}

function forDestructuringDeclarationKind(
    initializer: ts.VariableDeclarationList,
): ForDestructuringBinding["declarationKind"] {
    if ((initializer.flags & ts.NodeFlags.BlockScoped) === 0) return "var";
    return forLoopDeclarationKind(initializer);
}

function forLoopBinding(
    initializer: ts.ForInitializer,
    ctx: Ctx,
): ForInOfLoop["init"] {
    if (!ts.isVariableDeclarationList(initializer)) {
        const patternCtx = { ...ctx, preserveUndefined: true };
        return convertForInOfAssignmentTarget(initializer, patternCtx);
    }
    if (initializer.declarations.length !== 1) {
        fail(
            "`for...in`/`for...of` initializer must declare a single variable.",
        );
    }
    const target = initializer.declarations[0].name;
    if (ts.isIdentifier(target)) {
        return {
            declarationKind: forLoopDeclarationKind(initializer),
            name: target.text,
        };
    }
    const patternCtx = { ...ctx, preserveUndefined: true };
    const pattern = convertForBindingPattern(target, patternCtx);
    return {
        declarationKind: forDestructuringDeclarationKind(initializer),
        pattern,
    };
}

function convertForOf(node: ts.ForOfStatement, ctx: Ctx): Ast {
    const loopCtx = withLoop(ctx);
    const binding = forLoopBinding(node.initializer, ctx);
    const loop: ForInOfLoop = {
        kind: "ForInOfLoop",
        init: binding,
        operator: "of",
        iterable: convertExpression(node.expression, loopCtx),
        body: convertBlockOrSingle(node.statement, loopCtx),
    };
    if (node.awaitModifier) loop.await = true;
    return loop;
}

function convertForIn(node: ts.ForInStatement, ctx: Ctx): Ast {
    const loopCtx = withLoop(ctx);
    const binding = forLoopBinding(node.initializer, ctx);
    return {
        kind: "ForInOfLoop",
        init: binding,
        operator: "in",
        iterable: convertExpression(node.expression, loopCtx),
        body: convertBlockOrSingle(node.statement, loopCtx),
    };
}

function convertWhile(node: ts.WhileStatement, ctx: Ctx): Ast {
    const loopVariable = `__while_${ctx.whileCounter.value}`;
    ctx.whileCounter.value += 1;

    const loopCtx = withLoop(ctx);
    return {
        kind: "ClassicForLoop",
        init: {
            kind: "LetStatement",
            jsDoc: [],
            name: loopVariable,
            value: { kind: "NumberExpression", value: 0 },
        },
        condition: convertExpression(node.expression, loopCtx),
        increment: { kind: "IncrementExpression", variable: loopVariable },
        body: convertBlockOrSingle(node.statement, loopCtx),
    };
}

function convertDoWhile(node: ts.DoStatement, ctx: Ctx): Ast {
    const loopCtx = withLoop(ctx);
    return {
        kind: "DoWhileLoop",
        condition: convertExpression(node.expression, loopCtx),
        body: convertBlockOrSingle(node.statement, loopCtx),
    };
}

function convertClass(node: ts.ClassDeclaration, ctx: Ctx): ClassDeclaration;
function convertClass(node: ts.ClassExpression, ctx: Ctx): ClassExpression;
function convertClass(
    node: ts.ClassDeclaration | ts.ClassExpression,
    ctx: Ctx,
): ClassDeclaration | ClassExpression {
    const genericContext = genericParameterContextFromSyntax(
        node.typeParameters,
    );
    const heritage = node.heritageClauses?.find(
        (h) => h.token === ts.SyntaxKind.ExtendsKeyword,
    );
    const superExpr = heritage?.types[0]?.expression;

    return {
        ...(ts.isClassExpression(node)
            ? {
                  kind: "ClassExpression" as const,
                  name: node.name?.text ?? null,
              }
            : {
                  kind: "ClassDeclaration" as const,
                  name: node.name?.text ?? "default",
              }),
        jsDoc: [],
        superClass: superExpr
            ? ts.isParenthesizedExpression(superExpr)
                ? {
                      kind: "ParenthesizedExpression",
                      value: convertExpression(superExpr.expression, ctx),
                  }
                : convertExpression(superExpr, ctx)
            : null,
        ...(heritage?.types[0]?.typeArguments
            ? {
                  superTypeArguments: heritage.types[0].typeArguments.map(
                      (type) => typeFromSyntax(type, genericContext.bindings),
                  ),
              }
            : {}),
        ...(node.typeParameters?.length
            ? { typeParameters: genericContext.typeParameters }
            : {}),
        ...(node.heritageClauses?.some(
            (clause) => clause.token === ts.SyntaxKind.ImplementsKeyword,
        )
            ? {
                  implementsTypes: node.heritageClauses
                      .filter(
                          (clause) =>
                              clause.token === ts.SyntaxKind.ImplementsKeyword,
                      )
                      .flatMap((clause) =>
                          clause.types.map((type) =>
                              typeFromExpressionWithTypeArguments(
                                  type,
                                  genericContext.bindings,
                              ),
                          ),
                      ),
              }
            : {}),
        body: convertClassBody(node.members, ctx, genericContext.bindings),
    };
}

function convertInterface(node: ts.InterfaceDeclaration): InterfaceDeclaration {
    const genericContext = genericParameterContextFromSyntax(
        node.typeParameters,
    );
    return {
        kind: "InterfaceDeclaration",
        jsDoc: [],
        name: node.name.text,
        typeParameters: genericContext.typeParameters,
        extends:
            node.heritageClauses?.flatMap((clause) =>
                clause.types.map((type) =>
                    typeFromExpressionWithTypeArguments(
                        type,
                        genericContext.bindings,
                    ),
                ),
            ) ?? [],
        members: typePropertiesFromSyntax(
            node.members,
            genericContext.bindings,
        ),
    };
}

function convertTypeAlias(node: ts.TypeAliasDeclaration): TypeAliasDeclaration {
    const genericContext = genericParameterContextFromSyntax(
        node.typeParameters,
    );
    return {
        kind: "TypeAliasDeclaration",
        jsDoc: [],
        name: node.name.text,
        typeParameters: genericContext.typeParameters,
        type: typeFromSyntax(node.type, genericContext.bindings),
    };
}

function convertEnum(node: ts.EnumDeclaration): EnumDeclaration {
    return {
        kind: "EnumDeclaration",
        jsDoc: [],
        name: node.name.text,
        isConst: modifierNamed(node, ts.SyntaxKind.ConstKeyword),
        members: node.members.map((member) => ({
            name: member.name.getText(),
            initializer: member.initializer?.getText() ?? null,
        })),
    };
}

function decoratorsOf(node: ts.Node): string[] {
    return (
        ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []
    ).map((decorator) => decorator.getText());
}

function decorate(declaration: Ast, node: ts.Node): Ast {
    const decorators = decoratorsOf(node);
    if (decorators.length === 0) return declaration;
    const result: DecoratedDeclaration = {
        kind: "DecoratedDeclaration",
        jsDoc: [],
        decorators,
        declaration,
    };
    return result;
}

function convertTry(node: ts.TryStatement, ctx: Ctx): Ast {
    const tryBlock = convertStatements(node.tryBlock.statements, ctx);
    const clause = node.catchClause;
    const catchParameter = clause?.variableDeclaration
        ? bindingName(clause.variableDeclaration.name)
        : null;
    const catchBlock = clause
        ? convertStatements(clause.block.statements, ctx)
        : null;

    if (node.finallyBlock) {
        return {
            kind: "TryFinallyStatement",
            tryBlock,
            catchParameter,
            catchBlock,
            finallyBlock: convertStatements(node.finallyBlock.statements, ctx),
        };
    }
    if (!catchBlock) {
        fail("`try` needs a `catch` or `finally` block.");
    }

    return {
        kind: "TryCatchStatement",
        catchParameter: catchParameter ?? "",
        tryBlock,
        catchBlock,
    };
}

function convertImport(node: ts.ImportDeclaration): Ast {
    if (!ts.isStringLiteral(node.moduleSpecifier)) {
        fail("Import source must be a string literal.");
    }
    const clause = node.importClause;
    const defaultImport = clause?.name ? clause.name.text : null;
    const namedImports: string[] = [];

    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const spec of clause.namedBindings.elements) {
            if (spec.isTypeOnly) continue;
            namedImports.push(
                spec.propertyName
                    ? `${spec.propertyName.text} as ${spec.name.text}`
                    : spec.name.text,
            );
        }
    } else if (
        clause?.namedBindings &&
        ts.isNamespaceImport(clause.namedBindings)
    ) {
        if (defaultImport !== null) {
            fail(
                "Combining a default import with a namespace import is not supported by this Coed AST.",
            );
        }
        return {
            kind: "ImportNamespaceStatement",
            name: clause.namedBindings.name.text,
            source: node.moduleSpecifier.text,
        };
    }

    return {
        kind: "ImportStatement",
        defaultImport,
        namedImports,
        source: node.moduleSpecifier.text,
    };
}

function exportSpecifierName(element: ts.ExportSpecifier): string {
    return element.propertyName
        ? `${element.propertyName.text} as ${element.name.text}`
        : element.name.text;
}

function createExportDeclaration(declaration: Ast): ExportDeclarationStatement {
    if (
        declaration.kind !== "LetStatement" &&
        declaration.kind !== "LetListStatement" &&
        declaration.kind !== "ConstStatement" &&
        declaration.kind !== "DestructuringDeclaration" &&
        declaration.kind !== "FunctionDeclaration"
    ) {
        fail("Unsupported export declaration.");
    }
    return {
        kind: "ExportDeclarationStatement",
        jsDoc: [],
        declaration,
    };
}

function convertExportDeclarationStatement(node: ts.Statement, ctx: Ctx): Ast {
    if (ts.isVariableStatement(node)) {
        return createExportDeclaration(convertVariableStatement(node, ctx));
    }

    if (ts.isFunctionDeclaration(node)) {
        return {
            kind: "ExportDeclarationStatement",
            jsDoc: [],
            declaration: convertFunctionDeclaration(node, ctx),
        };
    }

    if (ts.isClassDeclaration(node)) {
        return {
            kind: "ExportDeclarationStatement",
            jsDoc: [],
            declaration: convertClass(node, ctx),
        };
    }

    if (ts.isInterfaceDeclaration(node)) {
        return {
            kind: "ExportDeclarationStatement",
            jsDoc: [],
            declaration: convertInterface(node),
        };
    }

    if (ts.isTypeAliasDeclaration(node)) {
        return {
            kind: "ExportDeclarationStatement",
            jsDoc: [],
            declaration: convertTypeAlias(node),
        };
    }

    if (ts.isEnumDeclaration(node)) {
        return {
            kind: "ExportDeclarationStatement",
            jsDoc: [],
            declaration: convertEnum(node),
        };
    }

    fail("Unsupported export declaration.");
}

function convertFunctionDeclaration(
    node: ts.FunctionDeclaration,
    ctx: Ctx,
): FunctionDeclaration {
    if (
        !node.body ||
        (!node.name && !modifierNamed(node, ts.SyntaxKind.DefaultKeyword))
    ) {
        fail(
            "Function declarations must have a body and a name unless they are default exports.",
        );
    }
    const parameters = convertParameters(node.parameters, ctx);
    return {
        kind: "FunctionDeclaration",
        jsDoc: [],
        isAsync: modifierNamed(node, ts.SyntaxKind.AsyncKeyword),
        ...(node.asteriskToken ? { isGenerator: true } : {}),
        name: node.name?.text ?? "default",
        parameters: parameters.names,
        ...functionTypes(node, ctx),
        body: [
            ...parameters.prelude,
            ...convertStatements(node.body.statements, withFunction(ctx)),
        ],
    };
}

function isIterationStatement(node: ts.Statement): boolean {
    if (ts.isLabeledStatement(node)) {
        return isIterationStatement(node.statement);
    }
    return (
        ts.isDoStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isForStatement(node) ||
        ts.isWhileStatement(node)
    );
}

function convertLabeledStatement(
    node: ts.LabeledStatement,
    ctx: Ctx,
): LabeledStatement {
    const labels = new Map(ctx.labels);
    labels.set(node.label.text, isIterationStatement(node.statement));
    return {
        kind: "LabeledStatement",
        label: node.label.text,
        body: ts.isBlock(node.statement)
            ? [
                  {
                      kind: "BlockStatement",
                      body: convertStatements(node.statement.statements, {
                          ...ctx,
                          labels,
                      }),
                  },
              ]
            : convertBlockOrSingle(node.statement, { ...ctx, labels }),
    };
}

// A `break` only counts as a jump when it leaves the enclosing switch being converted.
function endsWithJump(
    statements: readonly ts.Statement[],
    breakCounts: boolean,
): boolean {
    if (statements.length === 0) return false;
    const last = statements[statements.length - 1];
    if (ts.isBlock(last)) return endsWithJump(last.statements, breakCounts);
    if (ts.isIfStatement(last)) {
        return (
            endsWithJump([last.thenStatement], breakCounts) &&
            last.elseStatement !== undefined &&
            endsWithJump([last.elseStatement], breakCounts)
        );
    }
    if (ts.isSwitchStatement(last)) {
        const clauses = last.caseBlock.clauses;
        return (
            clauses.some(ts.isDefaultClause) &&
            clauses.every(
                (clause) =>
                    clause.statements.length === 0 ||
                    endsWithJump(clause.statements, false),
            ) &&
            endsWithJump(clauses[clauses.length - 1].statements, false)
        );
    }
    return (
        (breakCounts && ts.isBreakStatement(last) && !last.label) ||
        ts.isReturnStatement(last) ||
        ts.isThrowStatement(last) ||
        ts.isContinueStatement(last)
    );
}

function unwrapCaseBody(
    statements: readonly ts.Statement[],
): readonly ts.Statement[] {
    return statements.length === 1 && ts.isBlock(statements[0])
        ? statements[0].statements
        : statements;
}

type SwitchGroup = {
    tests: ts.Expression[];
    isDefault: boolean;
    statements: readonly ts.Statement[];
};

// Desugars a switch into an if/else-if chain; fallthrough is expanded by repeating the following case bodies.
function convertSwitch(node: ts.SwitchStatement, ctx: Ctx): Ast[] {
    const rawGroups: SwitchGroup[] = [];
    let tests: ts.Expression[] = [];
    let isDefault = false;

    node.caseBlock.clauses.forEach((clause, index) => {
        if (ts.isCaseClause(clause)) tests.push(clause.expression);
        else isDefault = true;

        const isLast = index === node.caseBlock.clauses.length - 1;
        if (clause.statements.length === 0 && !isLast) return;

        rawGroups.push({
            tests,
            isDefault,
            statements: unwrapCaseBody(clause.statements),
        });
        tests = [];
        isDefault = false;
    });

    const groups = rawGroups.map((group, index): SwitchGroup => {
        let statements = group.statements;
        for (
            let next = index + 1;
            !endsWithJump(statements, true) && next < rawGroups.length;
            next++
        ) {
            statements = [...statements, ...rawGroups[next].statements];
        }
        const last =
            statements.length > 0
                ? statements[statements.length - 1]
                : null;
        const body =
            last && ts.isBreakStatement(last) && !last.label
                ? statements.slice(0, -1)
                : statements;
        return { ...group, statements: body };
    });

    const bodyOf = (group: SwitchGroup): Ast[] =>
        convertStatements(group.statements, ctx);
    const conditionOf = (group: SwitchGroup): Expression =>
        group.tests
            .map((test): Expression => ({
                kind: "EqualityExpression",
                left: convertExpression(node.expression, ctx),
                right: convertExpression(test, ctx),
            }))
            .reduce((left, right): Expression => ({
                kind: "OrExpression",
                left,
                right,
            }));

    const defaultGroup = groups.find((group) => group.isDefault) ?? null;
    const tested = groups.filter((group) => !group.isDefault);
    if (tested.length === 0) {
        return defaultGroup ? bodyOf(defaultGroup) : [];
    }

    // A default sharing a group with cases still matches everything not matched elsewhere.
    const toIf = (index: number): IfStatement => {
        const group = tested[index];
        const result: IfStatement = {
            kind: "IfStatement",
            condition: conditionOf(group),
            thenBranch: bodyOf(group),
        };
        if (index + 1 < tested.length) {
            return { ...result, elseIf: toIf(index + 1) };
        }
        return defaultGroup
            ? { ...result, elseBranch: bodyOf(defaultGroup) }
            : result;
    };
    return [toIf(0)];
}

function convertStatement(node: ts.Statement, ctx: Ctx): Ast | Ast[] | null {
    if (ts.isBlock(node)) {
        return {
            kind: "BlockStatement",
            body: convertStatements(node.statements, ctx),
        };
    }
    if (ts.isLabeledStatement(node)) return convertLabeledStatement(node, ctx);
    if (ts.isVariableStatement(node) && hasDestructuringBinding(node)) {
        return convertDestructuringVariableStatement(node, ctx, false);
    }
    if (ts.isVariableStatement(node))
        return convertVariableStatement(node, ctx);
    if (ts.isIfStatement(node)) return convertIf(node, ctx);
    if (ts.isSwitchStatement(node)) return convertSwitch(node, ctx);
    if (ts.isForStatement(node)) return convertClassicFor(node, ctx);
    if (ts.isForOfStatement(node)) return convertForOf(node, ctx);
    if (ts.isForInStatement(node)) return convertForIn(node, ctx);
    if (ts.isWhileStatement(node)) return convertWhile(node, ctx);
    if (ts.isDoStatement(node)) return convertDoWhile(node, ctx);
    if (ts.isFunctionDeclaration(node))
        return convertFunctionDeclaration(node, ctx);
    if (ts.isClassDeclaration(node)) return convertClass(node, ctx);
    if (ts.isTryStatement(node)) return convertTry(node, ctx);
    if (ts.isImportDeclaration(node)) {
        if (node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword)
            return null;
        return convertImport(node);
    }

    if (ts.isReturnStatement(node)) {
        if (!ctx.insideFunction)
            fail("`return` is only allowed inside a function body.");
        return {
            kind: "ReturnStatement",
            value: node.expression
                ? convertExpression(node.expression, ctx)
                : null,
        };
    }

    if (ts.isBreakStatement(node)) {
        if (node.label ? !ctx.labels.has(node.label.text) : !ctx.insideForLoop)
            fail("`break` is only allowed inside a loop body.");
        return {
            kind: "BreakStatement",
            ...(node.label ? { label: node.label.text } : {}),
        };
    }

    if (ts.isContinueStatement(node)) {
        if (
            node.label
                ? ctx.labels.get(node.label.text) !== true
                : !ctx.insideForLoop
        )
            fail("`continue` is only allowed inside a loop body.");
        return {
            kind: "ContinueStatement",
            ...(node.label ? { label: node.label.text } : {}),
        };
    }

    if (ts.isThrowStatement(node)) {
        return {
            kind: "ThrowStatement",
            value: convertExpression(node.expression, ctx),
        };
    }

    if (node.kind === ts.SyntaxKind.WithStatement) {
        throw new ConversionError(
            "The `with` statement is not allowed in this JavaScript subset.",
            node.getStart(ctx.sourceFile),
            "I got stuck while parsing your JavaScript.",
            "`with` is infrequently used, deprecated, and usually only valuable in niche style-driven cases. Rewrite it using explicit property access or by assigning the object to a named variable first.",
            null,
        );
    }

    if (ts.isExportAssignment(node)) {
        const expr = node.expression;
        const value =
            ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)
                ? arrowOrFunctionToDeclaration("default", expr, ctx)
                : convertExpression(expr, ctx);
        return { kind: "ExportDefaultStatement", jsDoc: [], value };
    }

    if (ts.isExportDeclaration(node)) {
        if (node.isTypeOnly) return null;
        if (node.moduleSpecifier) {
            if (!ts.isStringLiteral(node.moduleSpecifier)) {
                fail("Export source must be a string literal.");
            }
            const source = node.moduleSpecifier.text;
            if (!node.exportClause) {
                return { kind: "ExportFromStatement", names: null, source };
            }
            if (!ts.isNamedExports(node.exportClause)) {
                fail(
                    "Namespace re-exports are not supported by this Coed AST.",
                );
            }
            const names: string[] = [];
            for (const element of node.exportClause.elements) {
                if (element.isTypeOnly) continue;
                names.push(exportSpecifierName(element));
            }
            return { kind: "ExportFromStatement", names, source };
        }
        if (node.exportClause && ts.isNamedExports(node.exportClause)) {
            return {
                kind: "ExportNamedStatement",
                names: node.exportClause.elements.map(exportSpecifierName),
            };
        }
        fail("Unsupported export declaration.");
    }

    if (ts.isInterfaceDeclaration(node)) return convertInterface(node);
    if (ts.isTypeAliasDeclaration(node)) return convertTypeAlias(node);
    if (ts.isEnumDeclaration(node)) return convertEnum(node);
    if (ts.isEmptyStatement(node)) return null;

    if (ts.isExpressionStatement(node)) {
        return {
            kind: "LineTerminatedExpression",
            expressions: [convertExpression(node.expression, ctx)],
        };
    }

    fail(`Unsupported statement: ${ts.SyntaxKind[node.kind]}`);
}

function hasExportModifier(node: ts.Node): boolean {
    return (
        ts.canHaveModifiers(node) &&
        modifierNamed(node, ts.SyntaxKind.ExportKeyword)
    );
}

function convertExportedDestructuringVariableStatement(
    statement: ts.VariableStatement,
    ctx: Ctx,
): Ast[] {
    const converted = convertDestructuringVariableStatement(
        statement,
        ctx,
        true,
    );
    const firstDeclaration = converted.length > 0 ? converted[0] : undefined;
    if (!firstDeclaration) return [];
    const remainingDeclarations = converted.slice(1);

    return [
        withNodeTypeInfo(
            withJsDoc(firstDeclaration, statement, ctx),
            statement,
            ctx,
        ),
        ...remainingDeclarations,
    ];
}

function convertStatements(
    statements: readonly ts.Statement[],
    ctx: Ctx,
): Ast[] {
    const out: Ast[] = [];
    for (const statement of statements) {
        try {
            if (
                hasExportModifier(statement) &&
                !ts.isExportDeclaration(statement) &&
                !ts.isExportAssignment(statement)
            ) {
                if (
                    ts.isVariableStatement(statement) &&
                    hasDestructuringBinding(statement)
                ) {
                    out.push(
                        ...convertExportedDestructuringVariableStatement(
                            statement,
                            ctx,
                        ),
                    );
                    continue;
                }

                const exported = convertExportDeclarationStatement(
                    statement,
                    ctx,
                );
                const declaration =
                    exported.kind === "ExportDeclarationStatement"
                        ? exported.declaration
                        : null;
                if (
                    modifierNamed(
                        statement as ts.HasModifiers,
                        ts.SyntaxKind.DefaultKeyword,
                    )
                ) {
                    if (
                        declaration?.kind !== "FunctionDeclaration" &&
                        declaration?.kind !== "ClassDeclaration"
                    ) {
                        fail(
                            "Only functions and classes can be default-exported declarations.",
                        );
                    }
                    out.push(
                        withNodeTypeInfo(
                            withJsDoc(
                                decorate(
                                    {
                                        kind: "ExportDefaultStatement",
                                        jsDoc: [],
                                        value: declaration,
                                    },
                                    statement,
                                ),
                                statement,
                                ctx,
                            ),
                            statement,
                            ctx,
                        ),
                    );
                } else {
                    out.push(
                        withNodeTypeInfo(
                            withJsDoc(
                                decorate(exported, statement),
                                statement,
                                ctx,
                            ),
                            statement,
                            ctx,
                        ),
                    );
                }
                continue;
            }

            const converted = convertStatement(statement, ctx);
            if (converted === null) continue;
            if (Array.isArray(converted)) {
                if (converted.length > 0 && ts.isVariableStatement(statement)) {
                    out.push(
                        withNodeTypeInfo(
                            withJsDoc(converted[0], statement, ctx),
                            statement,
                            ctx,
                        ),
                        ...converted.slice(1),
                    );
                } else {
                    out.push(...converted);
                }
            } else {
                const decorated = withNodeTypeInfo(
                    decorate(converted, statement),
                    statement,
                    ctx,
                );
                out.push(
                    ts.isVariableStatement(statement) ||
                        ts.isFunctionDeclaration(statement) ||
                        ts.isClassDeclaration(statement) ||
                        ts.isInterfaceDeclaration(statement) ||
                        ts.isTypeAliasDeclaration(statement) ||
                        ts.isEnumDeclaration(statement)
                        ? withJsDoc(decorated, statement, ctx)
                        : decorated,
                );
            }
        } catch (error) {
            if (error instanceof ConversionError) throw error;
            const message =
                error instanceof Error ? error.message : String(error);
            throw new ConversionError(
                message,
                statement.getStart(ctx.sourceFile),
                "I could not convert this TypeScript.",
                "This is valid TypeScript, but this construct is not represented by the current Coed AST.",
                "Check the marked syntax and choose a construct represented by Coed's AST.",
            );
        }
    }
    return out;
}

function assignmentTarget(expr: Expression): AssignmentTarget {
    if (
        expr.kind === "NameLookupExpression" ||
        expr.kind === "ObjectPropertyExpression" ||
        expr.kind === "ArrayAccessExpression"
    ) {
        return expr;
    }
    fail("Expected an assignment target");
}

function assignmentTargetToString(expr: Expression): string | undefined {
    if (expr.typeScriptTypes?.length) return undefined;
    if (expr.kind === "NameLookupExpression") return expr.name;
    if (expr.kind === "ThisExpression") return "this";
    if (
        expr.kind === "ObjectPropertyExpression" &&
        expr.property.kind === "NameLookupExpression"
    ) {
        const object = assignmentTargetToString(expr.object);
        if (object !== undefined) return `${object}.${expr.property.name}`;
    }
    if (expr.kind === "ArrayAccessExpression") {
        const array = assignmentTargetToString(expr.array);
        if (array === undefined) return undefined;
        if (expr.index.typeScriptTypes?.length) return undefined;
        if (expr.index.kind === "NumberExpression") {
            return `${array}[${expr.index.value}]`;
        }
        if (expr.index.kind === "NameLookupExpression") {
            return `${array}[${expr.index.name}]`;
        }
    }
    return undefined;
}

function updateTarget(expr: Expression): string | AssignmentTarget {
    const target = assignmentTarget(expr);
    return assignmentTargetToString(target) ?? target;
}

function convertPropertyName(name: ts.PropertyName): Expression {
    if (ts.isIdentifier(name))
        return { kind: "NameLookupExpression", name: name.text };
    if (ts.isNumericLiteral(name))
        return { kind: "NameLookupExpression", name: name.text };
    if (ts.isStringLiteral(name)) {
        return {
            kind: "StringLiteralExpression",
            values: [{ kind: "StringExpression", value: name.text }],
        };
    }
    fail("Unsupported object key.");
}

function asChainable(expr: Expression): ChainableExpression {
    switch (expr.kind) {
        case "NameLookupExpression":
        case "ThisExpression":
        case "SuperExpression":
        case "NewExpression":
        case "FunctionCallExpression":
        case "TaggedTemplateExpression":
        case "CallExpression":
        case "ObjectPropertyExpression":
        case "ObjectMethodCallExpression":
        case "ArrayAccessExpression":
        case "StringExpression":
        case "StringLiteralExpression":
        case "RegexExpression":
        case "ArrayExpression":
        case "ParenthesizedExpression":
            return expr;
        default:
            return { kind: "ParenthesizedExpression", value: expr };
    }
}

const BITWISE_OPERATOR_MAP: Partial<
    Record<ts.SyntaxKind, BitwiseExpression["operator"]>
> = {
    [ts.SyntaxKind.AmpersandToken]: "&",
    [ts.SyntaxKind.BarToken]: "|",
    [ts.SyntaxKind.CaretToken]: "^",
    [ts.SyntaxKind.LessThanLessThanToken]: "<<",
    [ts.SyntaxKind.GreaterThanGreaterThanToken]: ">>",
    [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken]: ">>>",
    [ts.SyntaxKind.AsteriskAsteriskToken]: "**",
};

const BINARY_OPERATOR_MAP: Partial<Record<ts.SyntaxKind, Expression["kind"]>> =
    {
        [ts.SyntaxKind.PlusToken]: "AdditionExpression",
        [ts.SyntaxKind.MinusToken]: "SubtractionExpression",
        [ts.SyntaxKind.AsteriskToken]: "MultiplicationExpression",
        [ts.SyntaxKind.SlashToken]: "DivisionExpression",
        [ts.SyntaxKind.PercentToken]: "ModuloExpression",
        [ts.SyntaxKind.CommaToken]: "CommaExpression",
        [ts.SyntaxKind.InstanceOfKeyword]: "InstanceOfExpression",
        [ts.SyntaxKind.AmpersandAmpersandToken]: "AndExpression",
        [ts.SyntaxKind.BarBarToken]: "OrExpression",
        [ts.SyntaxKind.EqualsEqualsEqualsToken]: "EqualityExpression",
        [ts.SyntaxKind.EqualsEqualsToken]: "LooseEqualityExpression",
        [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "InequalityExpression",
        [ts.SyntaxKind.ExclamationEqualsToken]: "LooseInequalityExpression",
        [ts.SyntaxKind.LessThanToken]: "LessThanExpression",
        [ts.SyntaxKind.InKeyword]: "InExpression",
        [ts.SyntaxKind.QuestionQuestionToken]: "NullishCoalescingExpression",
        [ts.SyntaxKind.GreaterThanToken]: "MoreThanExpression",
        [ts.SyntaxKind.LessThanEqualsToken]: "LessThanOrEqualExpression",
        [ts.SyntaxKind.GreaterThanEqualsToken]: "MoreThanOrEqualExpression",
    };

const ASSIGNMENT_OPERATOR_MAP: Partial<
    Record<ts.SyntaxKind, NonNullable<AssignmentExpression["operator"]>>
> = {
    [ts.SyntaxKind.AmpersandAmpersandEqualsToken]: "&&=",
    [ts.SyntaxKind.BarBarEqualsToken]: "||=",
    [ts.SyntaxKind.QuestionQuestionEqualsToken]: "??=",
    [ts.SyntaxKind.AmpersandEqualsToken]: "&=",
    [ts.SyntaxKind.BarEqualsToken]: "|=",
    [ts.SyntaxKind.CaretEqualsToken]: "^=",
    [ts.SyntaxKind.AsteriskEqualsToken]: "*=",
    [ts.SyntaxKind.SlashEqualsToken]: "/=",
    [ts.SyntaxKind.PercentEqualsToken]: "%=",
    [ts.SyntaxKind.AsteriskAsteriskEqualsToken]: "**=",
    [ts.SyntaxKind.LessThanLessThanEqualsToken]: "<<=",
    [ts.SyntaxKind.GreaterThanGreaterThanEqualsToken]: ">>=",
    [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken]: ">>>=",
};

function preserveAssignmentValueParentheses(
    source: ts.Expression,
    value: Expression,
): Expression {
    if (!ts.isParenthesizedExpression(source)) return value;
    if (value.kind !== "CommaExpression") return value;

    return { kind: "ParenthesizedExpression", value };
}

function convertAssignmentTarget(
    node: ts.Expression,
    ctx: Ctx,
    operator: AssignmentExpression["operator"] | undefined,
): ForDestructuringTarget {
    const isDestructuringAssignment =
        operator === undefined &&
        (ts.isArrayLiteralExpression(node) ||
            ts.isObjectLiteralExpression(node));
    if (!isDestructuringAssignment) {
        return assignmentTarget(convertExpression(node, ctx));
    }

    return convertForInOfAssignmentTarget(node, ctx);
}

function convertAssignmentExpression(
    node: ts.BinaryExpression,
    ctx: Ctx,
    operator?: AssignmentExpression["operator"],
): AssignmentExpression {
    const target = convertAssignmentTarget(node.left, ctx, operator);
    const value = convertExpression(node.right, ctx);

    if (operator === undefined) {
        return {
            kind: "AssignmentExpression",
            target,
            value: preserveAssignmentValueParentheses(node.right, value),
        };
    }

    return {
        kind: "AssignmentExpression",
        operator,
        target,
        value: preserveAssignmentValueParentheses(node.right, value),
    };
}

function convertBinary(node: ts.BinaryExpression, ctx: Ctx): Expression {
    const operator = node.operatorToken.kind;

    if (operator === ts.SyntaxKind.EqualsToken) {
        return convertAssignmentExpression(node, ctx);
    }

    const assignmentOperator = ASSIGNMENT_OPERATOR_MAP[operator];
    if (assignmentOperator) {
        return convertAssignmentExpression(node, ctx, assignmentOperator);
    }

    if (
        operator === ts.SyntaxKind.PlusEqualsToken ||
        operator === ts.SyntaxKind.MinusEqualsToken
    ) {
        const variable = updateTarget(convertExpression(node.left, ctx));
        const amount = preserveAssignmentValueParentheses(
            node.right,
            convertExpression(node.right, ctx),
        );
        return operator === ts.SyntaxKind.PlusEqualsToken
            ? { kind: "IncreaseExpression", variable, amount }
            : { kind: "DecreaseExpression", variable, amount };
    }

    const bitwiseOperator = BITWISE_OPERATOR_MAP[operator];
    if (bitwiseOperator) {
        const parent: Expression = {
            kind: "BitwiseExpression",
            operator: bitwiseOperator,
            left: NULL_EXPRESSION,
            right: NULL_EXPRESSION,
        };
        return {
            kind: "BitwiseExpression",
            operator: bitwiseOperator,
            left: convertOperand(node.left, ctx, parent, false),
            right: convertOperand(node.right, ctx, parent, true),
        };
    }

    const kind = BINARY_OPERATOR_MAP[operator];
    if (!kind) fail(`Unsupported binary operator: ${ts.SyntaxKind[operator]}`);

    const parent = {
        kind,
        left: NULL_EXPRESSION,
        right: NULL_EXPRESSION,
    } as Expression;
    return {
        kind,
        left: convertOperand(node.left, ctx, parent, false),
        right: convertOperand(node.right, ctx, parent, true),
    } as Expression;
}

const NULL_EXPRESSION: Expression = { kind: "NullExpression" };

const BITWISE_PRECEDENCE: Record<BitwiseOperator, number> = {
    "|": 3,
    "^": 3.2,
    "&": 3.4,
    "<<": 5.5,
    ">>": 5.5,
    ">>>": 5.5,
    "**": 8,
};

// Higher binds tighter; 99 means the expression never needs parentheses.
function precedence(expression: Expression): number {
    switch (expression.kind) {
        case "OrExpression":
        case "NullishCoalescingExpression":
            return 1;
        case "AndExpression":
            return 2;
        case "BitwiseExpression":
            return BITWISE_PRECEDENCE[expression.operator];
        case "EqualityExpression":
        case "InequalityExpression":
        case "LooseEqualityExpression":
        case "LooseInequalityExpression":
            return 4;
        case "LessThanExpression":
        case "MoreThanExpression":
        case "LessThanOrEqualExpression":
        case "MoreThanOrEqualExpression":
        case "InExpression":
        case "InstanceOfExpression":
            return 5;
        case "AdditionExpression":
        case "SubtractionExpression":
            return 6;
        case "MultiplicationExpression":
        case "DivisionExpression":
        case "ModuloExpression":
            return 7;
        case "NegationExpression":
        case "UnaryExpression":
        case "PrefixIncrementExpression":
        case "PrefixDecrementExpression":
        case "AwaitExpression":
            return 9;
        case "ConditionalExpression":
        case "ArrowFunctionExpression":
        case "AssignmentExpression":
        case "IncreaseExpression":
        case "DecreaseExpression":
        case "YieldExpression":
        case "SpreadExpression":
        case "CommaExpression":
            return 0;
        default:
            return 99;
    }
}

function wordUnaryOperand(value: Expression): Expression {
    return precedence(value) < 9
        ? { kind: "ParenthesizedExpression", value }
        : value;
}

// Source parentheses are kept only where dropping them would change the generated meaning.
function convertOperand(
    node: ts.Expression,
    ctx: Ctx,
    parent: Expression,
    isRight: boolean,
): Expression {
    const value = convertExpression(node, ctx);
    if (!ts.isParenthesizedExpression(node)) return value;

    const child = precedence(value);
    const isLogical = (kind: Expression["kind"]) =>
        kind === "OrExpression" || kind === "AndExpression";
    const mixesNullish =
        (parent.kind === "NullishCoalescingExpression" &&
            isLogical(value.kind)) ||
        (value.kind === "NullishCoalescingExpression" &&
            isLogical(parent.kind));
    const isExponent =
        parent.kind === "BitwiseExpression" && parent.operator === "**";
    if (
        child === 99 &&
        !(
            isExponent &&
            !isRight &&
            value.kind === "NumberExpression" &&
            (value.value < 0 || Object.is(value.value, -0))
        )
    )
        return value;
    const parentRank = precedence(parent);
    const needsParentheses =
        mixesNullish ||
        (isExponent &&
            !isRight &&
            (value.kind === "UnaryExpression" ||
                value.kind === "NegationExpression" ||
                value.kind === "AwaitExpression" ||
                (value.kind === "NumberExpression" &&
                    (value.value < 0 || Object.is(value.value, -0))))) ||
        child < parentRank ||
        (child === parentRank && (isRight || isExponent));

    return needsParentheses
        ? { kind: "ParenthesizedExpression", value }
        : value;
}

function convertElementAccess(
    node: ts.ElementAccessExpression,
    ctx: Ctx,
): Expression {
    const object = asChainable(convertExpression(node.expression, ctx));
    const optional = node.questionDotToken ? { optional: true } : {};
    if (ts.isStringLiteral(node.argumentExpression)) {
        const property: ObjectPropertyExpression["property"] = {
            kind: "StringLiteralExpression",
            values: [
                {
                    kind: "StringExpression",
                    value: node.argumentExpression.text,
                },
            ],
        };
        return {
            kind: "ObjectPropertyExpression",
            object,
            property,
            ...optional,
        };
    }

    const index = convertExpression(node.argumentExpression, ctx);
    return {
        kind: "ArrayAccessExpression",
        array: object,
        index,
        ...optional,
    } satisfies ArrayAccessExpression;
}

function convertCall(node: ts.CallExpression, ctx: Ctx): Expression {
    if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        return {
            kind: "ImportExpression",
            source: convertExpression(node.arguments[0], ctx),
        };
    }

    const args = node.arguments.map((a) => convertExpression(a, ctx));

    if (ts.isIdentifier(node.expression)) {
        return {
            kind: "FunctionCallExpression",
            functionName: node.expression.text,
            arguments: args,
            ...(node.questionDotToken ? { optional: true } : {}),
        };
    }

    if (node.expression.kind === ts.SyntaxKind.SuperKeyword) {
        return {
            kind: "FunctionCallExpression",
            functionName: "super",
            arguments: args,
        };
    }

    if (ts.isPropertyAccessExpression(node.expression)) {
        const object = asChainable(
            convertExpression(node.expression.expression, ctx),
        );
        return {
            kind: "ObjectMethodCallExpression",
            object,
            method: {
                kind: "NameLookupExpression",
                name: node.expression.name.text,
            },
            arguments: args,
            ...(node.expression.questionDotToken ? { optional: true } : {}),
            ...(node.questionDotToken ? { optionalCall: true } : {}),
        };
    }

    return {
        kind: "CallExpression",
        callee: asChainable(convertExpression(node.expression, ctx)),
        arguments: args,
        ...(node.questionDotToken ? { optional: true } : {}),
    };
}

function convertTemplateLiteral(
    node: ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression,
    ctx: Ctx,
): StringLiteralExpression {
    if (ts.isNoSubstitutionTemplateLiteral(node)) {
        return {
            kind: "StringLiteralExpression",
            values: [{ kind: "StringExpression", value: node.text }],
        };
    }

    return {
        kind: "StringLiteralExpression",
        values: [
            { kind: "StringExpression", value: node.head.text },
            ...node.templateSpans.flatMap((span): Expression[] => {
                const expression = convertExpression(span.expression, ctx);
                return [
                    expression.kind === "StringExpression"
                        ? {
                              kind: "ParenthesizedExpression",
                              value: expression,
                          }
                        : expression,
                    { kind: "StringExpression", value: span.literal.text },
                ];
            }),
        ],
    };
}

function convertExpression(node: ts.Expression, ctx: Ctx): Expression {
    const converted = withNodeTypeInfo(
        convertExpressionNode(node, ctx),
        node,
        ctx,
    );
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
        return {
            ...converted,
            typeScriptTypes: [
                ...(converted.typeScriptTypes ?? []),
                {
                    kind: ts.isAsExpression(node) ? "as" : "satisfies",
                    type: typeFromSyntax(node.type),
                },
            ],
        };
    }
    if (ts.isTypeAssertionExpression(node)) {
        return {
            ...converted,
            typeScriptTypes: [
                ...(converted.typeScriptTypes ?? []),
                { kind: "assertion", type: typeFromSyntax(node.type) },
            ],
        };
    }
    if (ts.isNonNullExpression(node)) {
        return {
            ...converted,
            typeScriptTypes: [
                ...(converted.typeScriptTypes ?? []),
                { kind: "nonNull" },
            ],
        };
    }
    return converted;
}

function convertExpressionNode(node: ts.Expression, ctx: Ctx): Expression {
    if (ts.isClassExpression(node)) {
        return convertClass(node, ctx);
    }
    if (ts.isParenthesizedExpression(node)) {
        const value = convertExpression(node.expression, ctx);
        let inner = node.expression;
        while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
        const endsChain =
            ts.isOptionalChain(inner) &&
            (ts.isPropertyAccessExpression(node.parent) ||
                ts.isElementAccessExpression(node.parent) ||
                ts.isCallExpression(node.parent) ||
                ts.isNewExpression(node.parent));
        return endsChain ? { kind: "ParenthesizedExpression", value } : value;
    }
    if (isTypeSyntaxExpression(node)) {
        return convertExpression(node.expression, ctx);
    }

    if (ts.isTaggedTemplateExpression(node)) {
        return {
            kind: "TaggedTemplateExpression",
            tag: asChainable(convertExpression(node.tag, ctx)),
            template: convertTemplateLiteral(node.template, ctx),
        };
    }

    if (ts.isNumericLiteral(node))
        return { kind: "NumberExpression", value: Number(node.text) };

    if (ts.isPrefixUnaryExpression(node)) {
        if (
            node.operator === ts.SyntaxKind.MinusToken &&
            ts.isNumericLiteral(node.operand)
        ) {
            return {
                kind: "NumberExpression",
                value: -Number(node.operand.text),
            };
        }
        if (node.operator === ts.SyntaxKind.ExclamationToken) {
            return {
                kind: "NegationExpression",
                value: convertOperand(
                    node.operand,
                    ctx,
                    { kind: "NegationExpression", value: NULL_EXPRESSION },
                    true,
                ),
            };
        }
        if (
            node.operator === ts.SyntaxKind.PlusPlusToken ||
            node.operator === ts.SyntaxKind.MinusMinusToken
        ) {
            const variable = updateTarget(convertExpression(node.operand, ctx));
            return node.operator === ts.SyntaxKind.PlusPlusToken
                ? { kind: "PrefixIncrementExpression", variable }
                : { kind: "PrefixDecrementExpression", variable };
        }
        const unaryOperators: Partial<
            Record<ts.PrefixUnaryOperator, "-" | "+" | "~">
        > = {
            [ts.SyntaxKind.MinusToken]: "-",
            [ts.SyntaxKind.PlusToken]: "+",
            [ts.SyntaxKind.TildeToken]: "~",
        };
        const operator = unaryOperators[node.operator];
        if (operator) {
            const stub: Expression = {
                kind: "UnaryExpression",
                operator,
                value: NULL_EXPRESSION,
            };
            const operand = convertOperand(node.operand, ctx, stub, true);
            // `- -x` would otherwise generate as the decrement `--x`.
            const nestsSign =
                operand.kind === "UnaryExpression" ||
                operand.kind === "PrefixIncrementExpression" ||
                operand.kind === "PrefixDecrementExpression" ||
                (node.operator === ts.SyntaxKind.MinusToken &&
                    operand.kind === "NumberExpression" &&
                    (operand.value < 0 || Object.is(operand.value, -0)));
            return {
                kind: "UnaryExpression",
                operator,
                value: nestsSign
                    ? { kind: "ParenthesizedExpression", value: operand }
                    : operand,
            };
        }
        fail(`Unsupported prefix operator: ${ts.SyntaxKind[node.operator]}`);
    }

    if (ts.isVoidExpression(node) || ts.isDeleteExpression(node)) {
        return {
            kind: "UnaryExpression",
            operator: ts.isVoidExpression(node) ? "void" : "delete",
            value: wordUnaryOperand(convertExpression(node.expression, ctx)),
        };
    }

    if (ts.isTypeOfExpression(node)) {
        return {
            kind: "UnaryExpression",
            operator: "typeof",
            value: wordUnaryOperand(convertExpression(node.expression, ctx)),
        };
    }

    if (ts.isPostfixUnaryExpression(node)) {
        const variable = updateTarget(convertExpression(node.operand, ctx));
        return node.operator === ts.SyntaxKind.PlusPlusToken
            ? { kind: "IncrementExpression", variable }
            : { kind: "DecrementExpression", variable };
    }

    if (ts.isStringLiteral(node))
        return { kind: "StringExpression", value: node.text };

    if (
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node)
    ) {
        return convertTemplateLiteral(node, ctx);
    }

    if (node.kind === ts.SyntaxKind.TrueKeyword)
        return { kind: "BooleanExpression", value: true };
    if (node.kind === ts.SyntaxKind.FalseKeyword)
        return { kind: "BooleanExpression", value: false };
    if (node.kind === ts.SyntaxKind.NullKeyword)
        return { kind: "NullExpression" };
    if (node.kind === ts.SyntaxKind.ThisKeyword)
        return { kind: "ThisExpression" };
    if (node.kind === ts.SyntaxKind.SuperKeyword)
        return { kind: "SuperExpression" };

    if (ts.isIdentifier(node)) {
        if (node.text === "undefined" && !ctx.preserveUndefined) {
            return { kind: "NullExpression" };
        }
        return { kind: "NameLookupExpression", name: node.text };
    }

    if (ts.isArrayLiteralExpression(node)) {
        return {
            kind: "ArrayExpression",
            elements: node.elements.map((element) =>
                ts.isOmittedExpression(element)
                    ? { kind: "ArrayHole" }
                    : convertExpression(element, ctx),
            ),
        };
    }

    if (ts.isObjectLiteralExpression(node)) {
        const properties: Record<string, Expression> = {};
        for (const prop of node.properties) {
            if (ts.isSpreadAssignment(prop)) {
                properties[`...${Object.keys(properties).length}`] = {
                    kind: "SpreadExpression",
                    value: convertExpression(prop.expression, ctx),
                };
                continue;
            }
            if (ts.isShorthandPropertyAssignment(prop)) {
                properties[prop.name.text] = {
                    kind: "NameLookupExpression",
                    name: prop.name.text,
                };
                continue;
            }
            if (
                ts.isMethodDeclaration(prop) ||
                ts.isGetAccessorDeclaration(prop) ||
                ts.isSetAccessorDeclaration(prop)
            ) {
                const nameNode = prop.name;
                if (
                    !ts.isIdentifier(nameNode) &&
                    !ts.isStringLiteral(nameNode) &&
                    !ts.isNumericLiteral(nameNode)
                ) {
                    fail("Unsupported object member name.");
                }
                if (!prop.body) fail("Object members must have a body.");
                const memberKind = ts.isGetAccessorDeclaration(prop)
                    ? "get"
                    : ts.isSetAccessorDeclaration(prop)
                      ? "set"
                      : "method";
                const parameters = convertParameters(prop.parameters, ctx);
                properties[
                    memberKind === "method"
                        ? nameNode.text
                        : `${memberKind} ${nameNode.text}`
                ] = {
                    kind: "ObjectMemberExpression",
                    memberKind,
                    name: nameNode.text,
                    isAsync: modifierNamed(prop, ts.SyntaxKind.AsyncKeyword),
                    ...(ts.isMethodDeclaration(prop) && prop.asteriskToken
                        ? { isGenerator: true }
                        : {}),
                    parameters: parameters.names,
                    ...functionTypes(prop, ctx),
                    body: [
                        ...parameters.prelude,
                        ...convertStatements(
                            prop.body.statements,
                            withFunction(ctx),
                        ),
                    ],
                };
                continue;
            }
            if (!ts.isPropertyAssignment(prop))
                fail(
                    "Only simple `key: value` object properties are supported.",
                );
            if (ts.isComputedPropertyName(prop.name)) {
                properties[`[${Object.keys(properties).length}]`] = {
                    kind: "ComputedPropertyExpression",
                    key: convertExpression(prop.name.expression, ctx),
                    value: convertExpression(prop.initializer, ctx),
                };
                continue;
            }
            const key = convertPropertyName(prop.name);
            const keyName =
                key.kind === "NameLookupExpression"
                    ? key.name
                    : (key as { values: { value: string }[] }).values[0].value;
            properties[keyName] = convertExpression(prop.initializer, ctx);
        }
        return { kind: "ObjectExpression", properties };
    }

    if (ts.isBinaryExpression(node)) return convertBinary(node, ctx);
    if (ts.isElementAccessExpression(node))
        return convertElementAccess(node, ctx);
    if (ts.isCallExpression(node)) return convertCall(node, ctx);

    if (ts.isNewExpression(node)) {
        return {
            kind: "NewExpression",
            callee: convertExpression(node.expression, ctx),
            arguments: (node.arguments ?? []).map((a) =>
                convertExpression(a, ctx),
            ),
        };
    }

    if (ts.isPropertyAccessExpression(node)) {
        const object = asChainable(convertExpression(node.expression, ctx));
        return {
            kind: "ObjectPropertyExpression",
            object,
            property: { kind: "NameLookupExpression", name: node.name.text },
            ...(node.questionDotToken ? { optional: true } : {}),
        };
    }

    if (ts.isMetaProperty(node)) {
        return {
            kind: "NameLookupExpression",
            name: `${ts.tokenToString(node.keywordToken)}.${node.name.text}`,
        };
    }

    if (ts.isRegularExpressionLiteral(node)) {
        return { kind: "RegexExpression", source: node.text };
    }

    if (ts.isSpreadElement(node)) {
        return {
            kind: "SpreadExpression",
            value: convertExpression(node.expression, ctx),
        };
    }

    if (ts.isConditionalExpression(node)) {
        const condition = convertExpression(node.condition, ctx);
        return {
            kind: "ConditionalExpression",
            condition:
                precedence(condition) === 0
                    ? { kind: "ParenthesizedExpression", value: condition }
                    : condition,
            whenTrue: preserveAssignmentValueParentheses(
                node.whenTrue,
                convertExpression(node.whenTrue, ctx),
            ),
            whenFalse: preserveAssignmentValueParentheses(
                node.whenFalse,
                convertExpression(node.whenFalse, ctx),
            ),
        };
    }

    if (ts.isAwaitExpression(node))
        return {
            kind: "AwaitExpression",
            value: convertExpression(node.expression, ctx),
        };

    if (ts.isYieldExpression(node)) {
        return {
            kind: "YieldExpression",
            value: node.expression
                ? convertExpression(node.expression, ctx)
                : null,
            ...(node.asteriskToken ? { isDelegated: true } : {}),
        };
    }

    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
        const parameters = convertParameters(node.parameters, ctx);
        const hasPrelude = parameters.prelude.length > 0;
        const bodyCtx = withFunction(ctx);
        const signature = {
            isAsync: modifierNamed(node, ts.SyntaxKind.AsyncKeyword),
            parameters: parameters.names,
            ...functionTypes(node, ctx),
        };
        if (ts.isFunctionExpression(node)) {
            return {
                kind: "FunctionExpression",
                name: node.name?.text ?? null,
                ...(node.asteriskToken ? { isGenerator: true } : {}),
                ...signature,
                body: [
                    ...parameters.prelude,
                    ...convertStatements(node.body.statements, bodyCtx),
                ],
            };
        }
        let body: Ast[] | Expression;
        if (ts.isBlock(node.body)) {
            const statements = convertStatements(node.body.statements, bodyCtx);
            body = hasPrelude
                ? [...parameters.prelude, ...statements]
                : statements;
        } else {
            const value = convertExpression(node.body, bodyCtx);
            body = hasPrelude
                ? [...parameters.prelude, { kind: "ReturnStatement", value }]
                : value;
        }
        return {
            kind: "ArrowFunctionExpression",
            ...signature,
            body,
        };
    }

    fail(`Unsupported expression: ${ts.SyntaxKind[node.kind]}`);
}

function parseSource(
    input: string,
    fileName: string,
    scriptKind: ts.ScriptKind,
): Result<Program> {
    try {
        const diagnostic = ts.transpileModule(input, {
            fileName,
            reportDiagnostics: true,
            compilerOptions: { jsx: ts.JsxEmit.Preserve },
        }).diagnostics?.[0];
        if (diagnostic) {
            const message = ts.flattenDiagnosticMessageText(
                diagnostic.messageText,
                "\n",
            );
            return {
                kind: "Err",
                error: formatLocatedError(
                    message,
                    diagnostic.start ?? 0,
                    input,
                    "I could not parse this TypeScript.",
                    "The TypeScript compiler could not build a syntax tree for this input.",
                    "Correct the syntax at the marked location and try parsing again.",
                ),
            };
        }

        const inferTypes =
            scriptKind === ts.ScriptKind.JS || scriptKind === ts.ScriptKind.JSX;
        let sourceFile = ts.createSourceFile(
            fileName,
            input,
            ts.ScriptTarget.Latest,
            true,
            scriptKind,
        );
        let typeChecker: ts.TypeChecker | undefined;
        if (inferTypes) {
            const absoluteFileName = ts.sys.resolvePath(fileName);
            const compilerOptions: ts.CompilerOptions = {
                allowJs: true,
                checkJs: true,
                noEmit: true,
                skipLibCheck: true,
                target: ts.ScriptTarget.Latest,
                jsx: ts.JsxEmit.Preserve,
            };
            const host = ts.createCompilerHost(compilerOptions);
            const getSourceFile = host.getSourceFile.bind(host);
            const fileExists = host.fileExists.bind(host);
            const readFile = host.readFile.bind(host);
            host.getSourceFile = (name, languageVersion, onError, createNew) =>
                ts.sys.resolvePath(name) === absoluteFileName
                    ? ts.createSourceFile(
                          name,
                          input,
                          languageVersion,
                          true,
                          scriptKind,
                      )
                    : getSourceFile(name, languageVersion, onError, createNew);
            host.fileExists = (name) =>
                ts.sys.resolvePath(name) === absoluteFileName ||
                fileExists(name);
            host.readFile = (name) =>
                ts.sys.resolvePath(name) === absoluteFileName
                    ? input
                    : readFile(name);
            const compilerProgram = ts.createProgram(
                [absoluteFileName],
                compilerOptions,
                host,
            );
            sourceFile =
                compilerProgram.getSourceFile(absoluteFileName) ?? sourceFile;
            typeChecker = compilerProgram.getTypeChecker();
        }
        const statements = convertStatements(
            sourceFile.statements,
            rootCtx(sourceFile, typeChecker, inferTypes),
        );

        const program: Program = [];
        for (const statement of statements) {
            if (statement.kind === "LineTerminatedExpression") {
                program.push(...statement.expressions);
                continue;
            }
            program.push(statement);
        }

        return { kind: "Ok", value: program };
    } catch (error) {
        if (error instanceof ConversionError) {
            return {
                kind: "Err",
                error: formatLocatedError(
                    error.message,
                    error.position,
                    input,
                    error.title,
                    error.hint,
                    error.suggestion,
                ),
            };
        }
        return {
            kind: "Err",
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

/** Parse source as TypeScript and convert it into Coed's Ast shape. */
export function parse(input: string): Result<Program> {
    return parseSource(input, "input.ts", ts.ScriptKind.TS);
}

/** Parse source using a filename to select TypeScript, TSX, JavaScript, or JSX syntax. */
export function parseTypeScript(
    input: string,
    fileName: string,
): Result<Program> {
    const extension = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
    const scriptKind =
        extension === ".tsx" || extension === ".jsx"
            ? ts.ScriptKind.TSX
            : extension === ".js"
              ? ts.ScriptKind.JS
              : ts.ScriptKind.TS;
    return parseSource(input, fileName, scriptKind);
}

/** Parse a single expression using the compiler-backed parser. */
export function parseExpression(input: string): Result<Expression> {
    // `super` alone is not valid TypeScript, but Coed models it as an expression.
    if (input.trim() === "super") {
        return { kind: "Ok", value: { kind: "SuperExpression" } };
    }
    const result = parse(`(${input});`);
    if (result.kind === "Err") return result;
    const value = result.value[0];
    if (!isExpression(value)) {
        return { kind: "Err", error: "Expected an expression" };
    }
    return { kind: "Ok", value };
}
