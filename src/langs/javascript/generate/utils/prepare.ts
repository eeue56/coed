import { isTypeNode } from "../../typeSystem.ts";
import type { GenericType, Program, TypeNode } from "../../types.ts";
import { isRecord } from "../../utils.ts";
import { renderType, renderTypeParameter } from "../type.ts";

const JAVASCRIPT_ONLY_TYPE_FIELDS = new Set([
    "typeAnnotation",
    "inferredType",
    "typeScriptTypes",
    "parameterTypeAnnotations",
    "parameterInferredTypes",
    "returnTypeAnnotation",
    "returnInferredType",
    "typeAnnotations",
    "typeParameters",
    "variableDeclarationKind",
    "variableTypeAnnotation",
    "variableIsArrowFunction",
    "superTypeArguments",
    "implementsTypes",
]);

function isTypeDeclaration(value: Record<string, unknown>): boolean {
    return (
        value.kind === "InterfaceDeclaration" ||
        value.kind === "TypeAliasDeclaration"
    );
}

function shouldOmitTypeDeclaration(
    value: Record<string, unknown>,
    shouldIncludeTypes: boolean,
): boolean {
    return !shouldIncludeTypes && isTypeDeclaration(value);
}

function shouldSkipJavaScriptTypeField(
    key: string,
    shouldIncludeTypes: boolean,
): boolean {
    return !shouldIncludeTypes && JAVASCRIPT_ONLY_TYPE_FIELDS.has(key);
}

function prepareArrayForGeneration(
    values: unknown[],
    shouldIncludeTypes: boolean,
): unknown[] {
    const preparedValues: unknown[] = [];

    for (const value of values) {
        const preparedValue = prepareNodeForGeneration(
            value,
            shouldIncludeTypes,
        );
        if (preparedValue !== null) preparedValues.push(preparedValue);
    }

    return preparedValues;
}

function prepareObjectFields(
    value: Record<string, unknown>,
    shouldIncludeTypes: boolean,
): Record<string, unknown> {
    const prepared: Record<string, unknown> = {};

    for (const [key, child] of Object.entries(value)) {
        if (shouldSkipJavaScriptTypeField(key, shouldIncludeTypes)) continue;
        if (
            value.kind === "LetListStatement" &&
            key === "typeAnnotations" &&
            Array.isArray(child)
        ) {
            const annotations: unknown[] = [];
            for (const annotation of child) {
                annotations.push(
                    prepareNodeForGeneration(annotation, shouldIncludeTypes),
                );
            }
            prepared[key] = annotations;
            continue;
        }

        prepared[key] = prepareNodeForGeneration(child, shouldIncludeTypes);
    }

    return prepared;
}

function typeFromAnnotationOrInference(
    annotation: unknown,
    inferred: unknown,
): TypeNode | undefined {
    if (isTypeNode(annotation)) return annotation;
    if (isTypeNode(inferred)) return inferred;
    return undefined;
}

function addVariableTypeAnnotation(node: Record<string, unknown>): void {
    const type = typeFromAnnotationOrInference(
        node.typeAnnotation,
        node.inferredType,
    );
    if (!type || typeof node.name !== "string") return;
    if (node.kind !== "LetStatement" && node.kind !== "ConstStatement") return;
    node.name = `${node.name}: ${renderType(type)}`;
}

function annotateVariableName(
    name: unknown,
    index: number,
    annotations: unknown[],
): string {
    const nameText = typeof name === "string" ? name : "";
    const annotation = annotations[index];
    if (!isTypeNode(annotation)) return nameText;
    return `${nameText}: ${renderType(annotation)}`;
}

function addVariableListTypeAnnotations(node: Record<string, unknown>): void {
    if (node.kind !== "LetListStatement") return;
    if (!Array.isArray(node.names)) return;

    const annotations = Array.isArray(node.typeAnnotations)
        ? node.typeAnnotations
        : [];
    node.names = node.names.map((name, index) =>
        annotateVariableName(name, index, annotations),
    );
}

function annotateParameter(
    parameter: unknown,
    index: number,
    annotations: unknown[],
    inferred: unknown[],
): string {
    const parameterText = typeof parameter === "string" ? parameter : "";
    const type = typeFromAnnotationOrInference(
        annotations[index],
        inferred[index],
    );
    if (!type) return parameterText;
    return `${parameterText}: ${renderType(type)}`;
}

function addParameterTypeAnnotations(node: Record<string, unknown>): void {
    if (!Array.isArray(node.parameters)) return;

    const annotations = Array.isArray(node.parameterTypeAnnotations)
        ? node.parameterTypeAnnotations
        : [];
    const inferred = Array.isArray(node.parameterInferredTypes)
        ? node.parameterInferredTypes
        : [];
    node.parameters = node.parameters.map((parameter, index) =>
        annotateParameter(parameter, index, annotations, inferred),
    );
}

function addReturnTypeAnnotation(node: Record<string, unknown>): void {
    const returnType = typeFromAnnotationOrInference(
        node.returnTypeAnnotation,
        node.returnInferredType,
    );
    if (returnType) node.returnTypeAnnotation = returnType;
}

function isGenericType(value: unknown): value is GenericType {
    return isTypeNode(value) && value.kind === "GenericType";
}

function genericTypeParameters(value: unknown): GenericType[] {
    if (!Array.isArray(value)) return [];
    return value.filter(isGenericType);
}

function addFunctionTypeParameters(node: Record<string, unknown>): void {
    if (node.kind !== "FunctionDeclaration") return;
    if (node.variableDeclarationKind) return;
    if (typeof node.name !== "string") return;

    const parameters = genericTypeParameters(node.typeParameters);
    if (parameters.length === 0) return;

    const renderedParameters = parameters.map(renderTypeParameter).join(", ");
    node.name = `${node.name}<${renderedParameters}>`;
    delete node.typeParameters;
}

function hasFunctionType(node: Record<string, unknown>): boolean {
    return (
        node.kind === "FunctionDeclaration" ||
        node.kind === "FunctionExpression" ||
        node.kind === "ArrowFunctionExpression" ||
        node.kind === "ObjectMemberExpression"
    );
}

function addFunctionTypeAnnotations(node: Record<string, unknown>): void {
    if (!hasFunctionType(node)) return;
    addParameterTypeAnnotations(node);
    addReturnTypeAnnotation(node);
    addFunctionTypeParameters(node);
}

function removeTypeMetadata(node: Record<string, unknown>): void {
    delete node.typeAnnotation;
    delete node.inferredType;
    delete node.returnInferredType;
    delete node.parameterTypeAnnotations;
    delete node.parameterInferredTypes;
}

function addTypeScriptAnnotations(node: Record<string, unknown>): void {
    addVariableTypeAnnotation(node);
    addVariableListTypeAnnotations(node);
    addFunctionTypeAnnotations(node);
    removeTypeMetadata(node);
}

function isTypeOnlyExport(node: Record<string, unknown>): boolean {
    if (node.kind !== "ExportDeclarationStatement") return false;
    if (node.declaration === null) return true;
    return isRecord(node.declaration) && isTypeDeclaration(node.declaration);
}

function shouldOmitJavaScriptDeclaration(
    node: Record<string, unknown>,
): boolean {
    if (isTypeOnlyExport(node)) return true;
    return node.kind === "DecoratedDeclaration" && node.declaration === null;
}

export function prepareNodeForGeneration(
    value: unknown,
    shouldIncludeTypes: boolean,
): unknown {
    if (Array.isArray(value)) {
        return prepareArrayForGeneration(value, shouldIncludeTypes);
    }
    if (!isRecord(value)) return value;
    if (shouldOmitTypeDeclaration(value, shouldIncludeTypes)) return null;

    const node = prepareObjectFields(value, shouldIncludeTypes);
    if (shouldIncludeTypes) {
        addTypeScriptAnnotations(node);
        return node;
    }
    if (shouldOmitJavaScriptDeclaration(node)) return null;
    return node;
}

export function prepareProgramForTypeScript(program: Program): Program {
    return prepareNodeForGeneration(program, true) as Program;
}

export function prepareProgramForJavaScript(program: Program): Program {
    return prepareNodeForGeneration(program, false) as Program;
}
