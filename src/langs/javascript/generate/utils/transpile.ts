import ts from "typescript";
import { isTypeSyntaxExpression } from "../../typeSyntax.ts";
import { isRecord } from "../../utils.ts";

function hasTypeModifier(node: ts.Node): boolean {
    if (!ts.canHaveModifiers(node)) return false;
    const modifiers = ts.getModifiers(node) ?? [];
    return modifiers.some(isTypeModifier);
}

function isTypeModifier(modifier: ts.ModifierLike): boolean {
    return [
        ts.SyntaxKind.PublicKeyword,
        ts.SyntaxKind.PrivateKeyword,
        ts.SyntaxKind.ProtectedKeyword,
        ts.SyntaxKind.ReadonlyKeyword,
        ts.SyntaxKind.AbstractKeyword,
        ts.SyntaxKind.DeclareKeyword,
        ts.SyntaxKind.OverrideKeyword,
    ].includes(modifier.kind);
}

function hasTypedPropertyDeclaration(node: ts.Node): boolean {
    return (
        ts.isPropertyDeclaration(node) &&
        (node.type !== undefined ||
            node.questionToken !== undefined ||
            node.exclamationToken !== undefined)
    );
}

function hasTypedCallableDeclaration(node: ts.Node): boolean {
    if (
        !ts.isMethodDeclaration(node) &&
        !ts.isConstructorDeclaration(node) &&
        !ts.isGetAccessorDeclaration(node) &&
        !ts.isSetAccessorDeclaration(node)
    ) {
        return false;
    }

    const hasReturnType =
        !ts.isConstructorDeclaration(node) && node.type !== undefined;
    const hasTypeParameters = (node.typeParameters?.length ?? 0) > 0;
    const hasTypedParameters = node.parameters.some(hasTypedParameter);
    return hasReturnType || hasTypeParameters || hasTypedParameters;
}

function hasTypedParameter(parameter: ts.ParameterDeclaration): boolean {
    return (
        parameter.type !== undefined || parameter.questionToken !== undefined
    );
}

function containsTypeSyntax(node: ts.Node): boolean {
    if (isTypeSyntaxExpression(node)) return true;

    if (
        hasTypeModifier(node) ||
        hasTypedPropertyDeclaration(node) ||
        hasTypedCallableDeclaration(node)
    ) {
        return true;
    }

    return ts.forEachChild(node, containsTypeSyntax) ?? false;
}

function classMemberHasTypeSyntax(source: string): boolean {
    const sourceFile = ts.createSourceFile(
        "coed-member.ts",
        `class __Coed { ${source} }`,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
    );
    const declaration = sourceFile.statements.find(ts.isClassDeclaration);
    return declaration?.members.some(containsTypeSyntax) ?? false;
}

function isEnumDeclaration(value: Record<string, unknown>): boolean {
    return value.kind === "EnumDeclaration";
}

function isTypedClassMember(value: Record<string, unknown>): boolean {
    return (
        value.kind === "TypeScriptClassMember" &&
        typeof value.source === "string" &&
        classMemberHasTypeSyntax(value.source)
    );
}

function arrayRequiresTranspile(values: unknown[]): boolean {
    return values.some(requiresTranspile);
}

function recordRequiresTranspile(value: Record<string, unknown>): boolean {
    if (isEnumDeclaration(value) || isTypedClassMember(value)) return true;
    return Object.values(value).some(requiresTranspile);
}

export function requiresTranspile(value: unknown): boolean {
    if (Array.isArray(value)) return arrayRequiresTranspile(value);
    if (!isRecord(value)) return false;
    return recordRequiresTranspile(value);
}

export function transpileProgram(program: string): string {
    return ts
        .transpileModule(program, {
            compilerOptions: {
                target: ts.ScriptTarget.Latest,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.Preserve,
            },
        })
        .outputText.trim();
}
