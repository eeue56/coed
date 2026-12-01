import ts from "typescript";
import type {
    ConditionalType,
    FixedType,
    FunctionType,
    FunctionTypeParameter,
    GenericType,
    Intersection,
    TupleTypeElement,
    TypeNode,
    TypeRecord,
    TypeRecordProperty,
    TypeReference,
    Union,
} from "./types.ts";

const MAX_TYPE_DEPTH = 12;

function opaqueType(source: string): TypeNode {
    return { kind: "OpaqueType", source };
}

export type GenericBindings = ReadonlyMap<string, string>;

export type GenericParameterContext = {
    typeParameters: GenericType[];
    bindings: Map<string, string>;
};

function genericParameterName(index: number): string {
    const letters = "abcdefghijklmnopqrstuvwxyz";
    let name = "";
    let value = index;

    do {
        name = letters[value % 26] + name;
        value = Math.floor(value / 26) - 1;
    } while (value >= 0);
    return name;
}

function genericBindingsFromSyntax(
    parameters: readonly ts.TypeParameterDeclaration[] | undefined,
    parentBindings: GenericBindings,
): Map<string, string> {
    const bindings = new Map(parentBindings);
    const firstIndex = new Set(parentBindings.values()).size;
    if (!parameters) return bindings;
    for (const [index, parameter] of parameters.entries()) {
        bindings.set(
            parameter.name.text,
            genericParameterName(firstIndex + index),
        );
    }
    return bindings;
}

function genericParameterFromSyntax(
    parameter: ts.TypeParameterDeclaration,
    bindings: GenericBindings,
): GenericType {
    const genericParameter: GenericType = {
        kind: "GenericType",
        name: bindings.get(parameter.name.text) ?? genericParameterName(0),
    };
    if (parameter.constraint) {
        genericParameter.constraint = typeFromSyntax(
            parameter.constraint,
            bindings,
        );
    }
    if (parameter.default) {
        genericParameter.defaultType = typeFromSyntax(
            parameter.default,
            bindings,
        );
    }
    return genericParameter;
}

export function genericParameterContextFromSyntax(
    parameters: readonly ts.TypeParameterDeclaration[] | undefined,
    parentBindings: GenericBindings = new Map(),
): GenericParameterContext {
    const bindings = genericBindingsFromSyntax(parameters, parentBindings);
    const typeParameters = genericParametersFromSyntax(parameters, bindings);
    return { typeParameters, bindings };
}

function genericParametersFromSyntax(
    parameters: readonly ts.TypeParameterDeclaration[] | undefined,
    bindings: GenericBindings,
): GenericType[] {
    if (!parameters) return [];
    return parameters.map((parameter) =>
        genericParameterFromSyntax(parameter, bindings),
    );
}

function propertyName(name: ts.PropertyName | ts.BindingName): string {
    return name.getText();
}

function functionParameterFromSyntax(
    parameter: ts.ParameterDeclaration,
    bindings: GenericBindings,
): FunctionTypeParameter {
    return {
        name: propertyName(parameter.name),
        type: parameter.type
            ? typeFromSyntax(parameter.type, bindings)
            : { kind: "PrimitiveType", name: "any" },
        optional: parameter.questionToken !== undefined,
        rest: parameter.dotDotDotToken !== undefined,
    };
}

function functionParametersFromSyntax(
    parameters: readonly ts.ParameterDeclaration[],
    bindings: GenericBindings,
): FunctionTypeParameter[] {
    return parameters.map((parameter) =>
        functionParameterFromSyntax(parameter, bindings),
    );
}

function functionTypeFromSyntax(
    typeParameters: readonly ts.TypeParameterDeclaration[] | undefined,
    parameters: readonly ts.ParameterDeclaration[],
    returnType: ts.TypeNode | undefined,
    parentBindings: GenericBindings,
): FunctionType {
    const context = genericParameterContextFromSyntax(
        typeParameters,
        parentBindings,
    );
    return {
        kind: "FunctionType",
        parameters: functionParametersFromSyntax(parameters, context.bindings),
        returnType: returnType
            ? typeFromSyntax(returnType, context.bindings)
            : { kind: "PrimitiveType", name: "void" },
        typeParameters: context.typeParameters,
    };
}

function propertyTypeFromSyntax(
    node: ts.PropertySignature | ts.MethodSignature,
    bindings: GenericBindings,
): TypeNode {
    if (ts.isMethodSignature(node)) {
        return functionTypeFromSyntax(
            node.typeParameters,
            node.parameters,
            node.type,
            bindings,
        );
    }
    if (!node.type) return { kind: "PrimitiveType", name: "any" };
    return typeFromSyntax(node.type, bindings);
}

function typePropertyFromSyntax(
    node: ts.PropertySignature | ts.MethodSignature,
    bindings: GenericBindings,
): TypeRecordProperty {
    return {
        name: propertyName(node.name),
        type: propertyTypeFromSyntax(node, bindings),
        optional: node.questionToken !== undefined,
        readonly: isReadonlyNode(node),
    };
}

function isReadonlyModifier(modifier: ts.Modifier): boolean {
    return modifier.kind === ts.SyntaxKind.ReadonlyKeyword;
}

function isReadonlyNode(node: ts.Node): boolean {
    if (!ts.canHaveModifiers(node)) return false;
    return (ts.getModifiers(node) ?? []).some(isReadonlyModifier);
}

function isSupportedTypeProperty(
    member: ts.TypeElement,
): member is ts.PropertySignature | ts.MethodSignature {
    return ts.isPropertySignature(member) || ts.isMethodSignature(member);
}

export function typePropertiesFromSyntax(
    members: readonly ts.TypeElement[],
    bindings: GenericBindings = new Map(),
): TypeRecordProperty[] {
    return members
        .filter(isSupportedTypeProperty)
        .map((member) => typePropertyFromSyntax(member, bindings));
}

function typeRecordFromSyntax(
    node: ts.TypeLiteralNode,
    bindings: GenericBindings,
): TypeRecord {
    return {
        kind: "TypeRecord",
        properties: typePropertiesFromSyntax(node.members, bindings),
    };
}

function fixedTypeFromSyntax(node: ts.LiteralTypeNode): FixedType | null {
    const literal = node.literal;
    if (
        ts.isStringLiteral(literal) ||
        ts.isNoSubstitutionTemplateLiteral(literal)
    ) {
        return {
            kind: "FixedType",
            value: literal.text,
            source: literal.getText(),
        };
    }
    if (ts.isNumericLiteral(literal)) {
        return {
            kind: "FixedType",
            value: Number(literal.text),
            source: literal.getText(),
        };
    }
    if (literal.kind === ts.SyntaxKind.TrueKeyword) {
        return { kind: "FixedType", value: true, source: "true" };
    }
    if (literal.kind === ts.SyntaxKind.FalseKeyword) {
        return { kind: "FixedType", value: false, source: "false" };
    }
    if (literal.kind === ts.SyntaxKind.NullKeyword) {
        return { kind: "FixedType", value: null, source: "null" };
    }
    return null;
}

function functionFromSyntax(
    node: ts.FunctionTypeNode | ts.ConstructorTypeNode,
    parentBindings: GenericBindings,
): FunctionType {
    return functionTypeFromSyntax(
        node.typeParameters,
        node.parameters,
        node.type,
        parentBindings,
    );
}

const keywordNames = new Map<ts.SyntaxKind, string>([
    [ts.SyntaxKind.AnyKeyword, "any"],
    [ts.SyntaxKind.UnknownKeyword, "unknown"],
    [ts.SyntaxKind.NumberKeyword, "number"],
    [ts.SyntaxKind.ObjectKeyword, "object"],
    [ts.SyntaxKind.BooleanKeyword, "boolean"],
    [ts.SyntaxKind.StringKeyword, "string"],
    [ts.SyntaxKind.SymbolKeyword, "symbol"],
    [ts.SyntaxKind.VoidKeyword, "void"],
    [ts.SyntaxKind.UndefinedKeyword, "undefined"],
    [ts.SyntaxKind.NeverKeyword, "never"],
    [ts.SyntaxKind.BigIntKeyword, "bigint"],
]);

function primitiveTypeFromSyntax(node: ts.TypeNode): TypeNode | undefined {
    const name = keywordNames.get(node.kind);
    return name ? { kind: "PrimitiveType", name } : undefined;
}

function unionTypeFromSyntax(
    node: ts.UnionTypeNode,
    bindings: GenericBindings,
): Union {
    return {
        kind: "Union",
        types: node.types.map((member) => typeFromSyntax(member, bindings)),
    };
}

function intersectionTypeFromSyntax(
    node: ts.IntersectionTypeNode,
    bindings: GenericBindings,
): Intersection {
    return {
        kind: "Intersection",
        types: node.types.map((member) => typeFromSyntax(member, bindings)),
    };
}

function genericReferenceFromSyntax(
    node: ts.TypeReferenceNode,
    bindings: GenericBindings,
): GenericType | undefined {
    if (!ts.isIdentifier(node.typeName)) return undefined;
    return genericTypeFromName(node.typeName.text, bindings);
}

function genericTypeFromName(
    sourceName: string,
    bindings: GenericBindings,
): GenericType | undefined {
    const name = bindings.get(sourceName);
    return name ? { kind: "GenericType", name } : undefined;
}

function typeReferenceFromSyntax(
    node: ts.TypeReferenceNode,
    bindings: GenericBindings,
): TypeReference {
    return {
        kind: "TypeReference",
        name: node.typeName.getText(),
        typeArguments:
            node.typeArguments?.map((argument) =>
                typeFromSyntax(argument, bindings),
            ) ?? [],
    };
}

function tupleTypeElementFromSyntax(
    element: ts.TypeNode,
    bindings: GenericBindings,
): TupleTypeElement {
    const isNamed = ts.isNamedTupleMember(element);
    const isRest =
        ts.isRestTypeNode(element) ||
        (isNamed && element.dotDotDotToken !== undefined);
    const isOptional =
        ts.isOptionalTypeNode(element) ||
        (isNamed && element.questionToken !== undefined);
    const elementType = ts.isNamedTupleMember(element)
        ? element.type
        : ts.isRestTypeNode(element) || ts.isOptionalTypeNode(element)
          ? element.type
          : element;

    return {
        type: typeFromSyntax(elementType, bindings),
        ...(isNamed ? { name: element.name.getText() } : {}),
        optional: isOptional,
        rest: isRest,
    };
}

function tupleTypeFromSyntax(
    node: ts.TupleTypeNode,
    bindings: GenericBindings,
): TypeNode {
    return {
        kind: "TupleType",
        elements: node.elements.map((element) =>
            tupleTypeElementFromSyntax(element, bindings),
        ),
    };
}

function typeOperatorName(node: ts.TypeOperatorNode): string {
    if (node.operator === ts.SyntaxKind.KeyOfKeyword) return "keyof";
    if (node.operator === ts.SyntaxKind.ReadonlyKeyword) return "readonly";
    return node.getText().split(/\s/, 1)[0];
}

function typeOperatorFromSyntax(
    node: ts.TypeOperatorNode,
    bindings: GenericBindings,
): TypeNode {
    return {
        kind: "TypeOperator",
        operator: typeOperatorName(node),
        type: typeFromSyntax(node.type, bindings),
    };
}

function indexedAccessTypeFromSyntax(
    node: ts.IndexedAccessTypeNode,
    bindings: GenericBindings,
): TypeNode {
    return {
        kind: "IndexedAccessType",
        objectType: typeFromSyntax(node.objectType, bindings),
        indexType: typeFromSyntax(node.indexType, bindings),
    };
}

function conditionalTypeFromSyntax(
    node: ts.ConditionalTypeNode,
    bindings: GenericBindings,
): ConditionalType {
    return {
        kind: "ConditionalType",
        checkType: typeFromSyntax(node.checkType, bindings),
        extendsType: typeFromSyntax(node.extendsType, bindings),
        trueType: typeFromSyntax(node.trueType, bindings),
        falseType: typeFromSyntax(node.falseType, bindings),
    };
}

export function typeFromSyntax(
    node: ts.TypeNode,
    bindings: GenericBindings = new Map(),
): TypeNode {
    if (ts.isParenthesizedTypeNode(node)) {
        return typeFromSyntax(node.type, bindings);
    }

    const primitiveType = primitiveTypeFromSyntax(node);
    if (primitiveType) return primitiveType;
    if (ts.isLiteralTypeNode(node)) {
        return fixedTypeFromSyntax(node) ?? opaqueType(node.getText());
    }
    if (ts.isUnionTypeNode(node)) return unionTypeFromSyntax(node, bindings);
    if (ts.isIntersectionTypeNode(node)) {
        return intersectionTypeFromSyntax(node, bindings);
    }
    if (ts.isTypeReferenceNode(node)) {
        return (
            genericReferenceFromSyntax(node, bindings) ??
            typeReferenceFromSyntax(node, bindings)
        );
    }

    if (ts.isTypeLiteralNode(node)) return typeRecordFromSyntax(node, bindings);
    if (ts.isArrayTypeNode(node)) {
        return {
            kind: "ArrayType",
            elementType: typeFromSyntax(node.elementType, bindings),
        };
    }
    if (ts.isTupleTypeNode(node)) {
        return tupleTypeFromSyntax(node, bindings);
    }
    if (ts.isFunctionTypeNode(node) || ts.isConstructorTypeNode(node)) {
        return functionFromSyntax(node, bindings);
    }
    if (ts.isTypeOperatorNode(node)) {
        return typeOperatorFromSyntax(node, bindings);
    }
    if (ts.isIndexedAccessTypeNode(node)) {
        return indexedAccessTypeFromSyntax(node, bindings);
    }
    if (ts.isConditionalTypeNode(node)) {
        return conditionalTypeFromSyntax(node, bindings);
    }
    return opaqueType(node.getText());
}

export function typeParametersFromSyntax(
    parameters: readonly ts.TypeParameterDeclaration[] | undefined,
): GenericType[] {
    return genericParameterContextFromSyntax(parameters).typeParameters;
}

type TypeReferenceReplacement = {
    start: number;
    end: number;
    name: string;
};

function collectTypeReferenceReplacements(
    node: ts.Node,
    sourceStart: number,
    bindings: GenericBindings,
    replacements: TypeReferenceReplacement[],
): void {
    const pendingNodes = [node];
    while (pendingNodes.length > 0) {
        const currentNode = pendingNodes.pop();
        if (!currentNode) continue;

        addTypeReferenceReplacement(
            currentNode,
            sourceStart,
            bindings,
            replacements,
        );
        for (const child of currentNode.getChildren()) {
            pendingNodes.push(child);
        }
    }
}

function addTypeReferenceReplacement(
    node: ts.Node,
    sourceStart: number,
    bindings: GenericBindings,
    replacements: TypeReferenceReplacement[],
): void {
    if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) {
        return;
    }
    const name = bindings.get(node.typeName.text);
    if (name) {
        replacements.push({
            start: node.typeName.getStart() - sourceStart,
            end: node.typeName.getEnd() - sourceStart,
            name,
        });
    }
}

function applySourceReplacement(
    source: string,
    replacement: TypeReferenceReplacement,
): string {
    return `${source.slice(0, replacement.start)}${replacement.name}${source.slice(replacement.end)}`;
}

export function renameTypeReferencesInSource(
    node: ts.Node,
    bindings: GenericBindings,
): string {
    const source = node.getText();
    const start = node.getStart();
    const replacements: TypeReferenceReplacement[] = [];
    collectTypeReferenceReplacements(node, start, bindings, replacements);
    replacements.sort((left, right) => right.start - left.start);
    return replacements.reduce(applySourceReplacement, source);
}

export function typeFromExpressionWithTypeArguments(
    node: ts.ExpressionWithTypeArguments,
    bindings: GenericBindings = new Map(),
): TypeNode {
    if (ts.isIdentifier(node.expression)) {
        const genericType = genericTypeFromName(node.expression.text, bindings);
        if (genericType) return genericType;
    }
    return {
        kind: "TypeReference",
        name: node.expression.getText(),
        typeArguments:
            node.typeArguments?.map((type) => typeFromSyntax(type, bindings)) ??
            [],
    };
}

export function isTypeNode(value: unknown): value is TypeNode {
    if (typeof value !== "object" || value === null || !("kind" in value)) {
        return false;
    }
    switch (value.kind) {
        case "PrimitiveType":
        case "FixedType":
        case "TypeReference":
        case "GenericType":
        case "TypeRecord":
        case "Union":
        case "Intersection":
        case "ArrayType":
        case "TupleType":
        case "FunctionType":
        case "TypeOperator":
        case "IndexedAccessType":
        case "ConditionalType":
        case "OpaqueType":
            return true;
    }

    return false;
}

type CheckerContext = {
    checker: ts.TypeChecker;
    location: ts.Node;
    ancestors: Set<ts.Type>;
    depth: number;
};

function childCheckerContext(context: CheckerContext): CheckerContext {
    return { ...context, depth: context.depth + 1 };
}

function referenceFromType(
    type: ts.Type,
    context: CheckerContext,
): TypeReference | null {
    const symbol = type.aliasSymbol ?? type.getSymbol();
    if (!symbol || symbol.getName() === "__type") return null;
    const typeArguments = typeArgumentsFromChecker(type, context);
    return {
        kind: "TypeReference",
        name: symbol.getName(),
        typeArguments: typeArguments.map((argument) =>
            typeFromChecker(argument, childCheckerContext(context)),
        ),
    };
}

function typeArgumentsFromChecker(
    type: ts.Type,
    context: CheckerContext,
): readonly ts.Type[] {
    if (type.aliasTypeArguments) return [...type.aliasTypeArguments];
    if (
        (type.flags & ts.TypeFlags.Object) === 0 ||
        ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0
    ) {
        return [];
    }
    return context.checker.getTypeArguments(type as ts.TypeReference);
}

function fixedTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): FixedType | undefined {
    const flags = type.flags;
    if (flags & ts.TypeFlags.StringLiteral) {
        return {
            kind: "FixedType",
            value: (type as ts.StringLiteralType).value,
        };
    }
    if (flags & ts.TypeFlags.NumberLiteral) {
        return {
            kind: "FixedType",
            value: (type as ts.NumberLiteralType).value,
        };
    }
    if (flags & ts.TypeFlags.BooleanLiteral) {
        return {
            kind: "FixedType",
            value:
                context.checker.typeToString(type, context.location) === "true",
        };
    }
    return undefined;
}

const primitiveTypeNames: readonly {
    flag: ts.TypeFlags;
    name: string;
}[] = [
    { flag: ts.TypeFlags.Any, name: "any" },
    { flag: ts.TypeFlags.Unknown, name: "unknown" },
    { flag: ts.TypeFlags.Never, name: "never" },
    { flag: ts.TypeFlags.Void, name: "void" },
    { flag: ts.TypeFlags.Undefined, name: "undefined" },
    { flag: ts.TypeFlags.Null, name: "null" },
    { flag: ts.TypeFlags.String, name: "string" },
    { flag: ts.TypeFlags.Number, name: "number" },
    { flag: ts.TypeFlags.Boolean, name: "boolean" },
    { flag: ts.TypeFlags.BigInt, name: "bigint" },
    { flag: ts.TypeFlags.ESSymbol, name: "symbol" },
];

function primitiveTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): TypeNode | undefined {
    const fixedType = fixedTypeFromChecker(type, context);
    if (fixedType) return fixedType;

    const primitiveType = primitiveTypeNames.find(
        ({ flag }) => (type.flags & flag) !== 0,
    );
    return primitiveType
        ? { kind: "PrimitiveType", name: primitiveType.name }
        : undefined;
}

function typeParameterIndex(declaration: ts.TypeParameterDeclaration): number {
    const siblings: ts.TypeParameterDeclaration[] = [];
    function collectTypeParameters(node: ts.Node): void {
        if (ts.isTypeParameterDeclaration(node)) siblings.push(node);
    }
    declaration.parent.forEachChild(collectTypeParameters);
    return siblings.indexOf(declaration);
}

function inferredGenericName(symbol: ts.Symbol | undefined): string {
    const declaration = symbol?.declarations?.find(
        ts.isTypeParameterDeclaration,
    );
    const index = declaration ? typeParameterIndex(declaration) : 0;
    return genericParameterName(Math.max(index, 0));
}

function genericTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): GenericType {
    const genericType: GenericType = {
        kind: "GenericType",
        name: inferredGenericName(type.getSymbol()),
    };
    const constraint = context.checker.getBaseConstraintOfType(type);
    if (constraint) {
        genericType.constraint = typeFromChecker(
            constraint,
            childCheckerContext(context),
        );
    }
    return genericType;
}

function typesFromChecker(
    types: readonly ts.Type[],
    context: CheckerContext,
): TypeNode[] {
    return types.map((type) =>
        typeFromChecker(type, childCheckerContext(context)),
    );
}

function unionTypeFromChecker(
    type: ts.UnionType,
    context: CheckerContext,
): TypeNode {
    return {
        kind: "Union",
        types: typesFromChecker(type.types, context),
    };
}

function intersectionTypeFromChecker(
    type: ts.IntersectionType,
    context: CheckerContext,
): TypeNode {
    return {
        kind: "Intersection",
        types: typesFromChecker(type.types, context),
    };
}

function arrayTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): TypeNode {
    const [elementType] = context.checker.getTypeArguments(
        type as ts.TypeReference,
    );
    return {
        kind: "ArrayType",
        elementType: typeFromChecker(elementType, childCheckerContext(context)),
    };
}

function tupleElementFromChecker(
    element: ts.Type,
    index: number,
    tupleType: ts.TupleType,
    context: CheckerContext,
): TupleTypeElement {
    return {
        type: typeFromChecker(element, childCheckerContext(context)),
        optional:
            (tupleType.elementFlags[index] & ts.ElementFlags.Optional) !== 0,
        rest: (tupleType.elementFlags[index] & ts.ElementFlags.Rest) !== 0,
    };
}

function tupleTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): TypeNode {
    const tupleType = type as ts.TupleTypeReference;
    const elements = context.checker
        .getTypeArguments(tupleType)
        .map((element, index) =>
            tupleElementFromChecker(element, index, tupleType.target, context),
        );
    return { kind: "TupleType", elements };
}

function parameterFromChecker(
    parameter: ts.Symbol,
    context: CheckerContext,
): FunctionTypeParameter {
    const declaration = parameter.valueDeclaration ?? context.location;
    const type = context.checker.getTypeOfSymbolAtLocation(
        parameter,
        declaration,
    );
    return {
        name: parameter.getName(),
        type: typeFromChecker(type, childCheckerContext(context)),
        optional: (parameter.flags & ts.SymbolFlags.Optional) !== 0,
        rest:
            ts.isParameter(declaration) &&
            declaration.dotDotDotToken !== undefined,
    };
}

function functionTypeFromChecker(
    signature: ts.Signature,
    context: CheckerContext,
): FunctionType {
    const parameters = signature
        .getParameters()
        .map((parameter) => parameterFromChecker(parameter, context));
    const returnType = typeFromChecker(
        signature.getReturnType(),
        childCheckerContext(context),
    );
    return {
        kind: "FunctionType",
        parameters,
        returnType,
        typeParameters: [],
    };
}

function functionTypeFromCheckerIfApplicable(
    type: ts.Type,
    properties: readonly ts.Symbol[],
    context: CheckerContext,
): FunctionType | undefined {
    const signatures = context.checker.getSignaturesOfType(
        type,
        ts.SignatureKind.Call,
    );
    if (signatures.length !== 1 || properties.length > 0) {
        return undefined;
    }
    return functionTypeFromChecker(signatures[0], context);
}

function propertyFromChecker(
    property: ts.Symbol,
    context: CheckerContext,
): TypeRecordProperty {
    const declaration =
        property.valueDeclaration ??
        property.declarations?.[0] ??
        context.location;
    const type = context.checker.getTypeOfSymbolAtLocation(
        property,
        declaration,
    );
    const readonly = isReadonlyNode(declaration);
    return {
        name: property.getName(),
        type: typeFromChecker(type, childCheckerContext(context)),
        optional: (property.flags & ts.SymbolFlags.Optional) !== 0,
        readonly,
    };
}

function typeRecordFromChecker(
    properties: readonly ts.Symbol[],
    context: CheckerContext,
): TypeNode {
    return {
        kind: "TypeRecord",
        properties: properties.map((property) =>
            propertyFromChecker(property, context),
        ),
    };
}

function expandedTypeFromChecker(
    type: ts.Type,
    context: CheckerContext,
): TypeNode {
    if (context.checker.isArrayType(type)) {
        return arrayTypeFromChecker(type, context);
    }
    if (context.checker.isTupleType(type)) {
        return tupleTypeFromChecker(type, context);
    }

    const properties = context.checker.getPropertiesOfType(type);
    const functionType = functionTypeFromCheckerIfApplicable(
        type,
        properties,
        context,
    );
    if (functionType) return functionType;
    if (properties.length > 0) {
        return typeRecordFromChecker(properties, context);
    }
    return opaqueType(context.checker.typeToString(type, context.location));
}

function typeFromChecker(type: ts.Type, context: CheckerContext): TypeNode {
    const primitiveType = primitiveTypeFromChecker(type, context);
    if (primitiveType) return primitiveType;
    if (type.flags & ts.TypeFlags.TypeParameter) {
        return genericTypeFromChecker(type, context);
    }
    if (type.flags & ts.TypeFlags.Union) {
        return unionTypeFromChecker(type as ts.UnionType, context);
    }
    if (type.flags & ts.TypeFlags.Intersection) {
        return intersectionTypeFromChecker(
            type as ts.IntersectionType,
            context,
        );
    }

    const reference = referenceFromType(type, context);
    if (reference) return reference;
    if (context.ancestors.has(type) || context.depth >= MAX_TYPE_DEPTH) {
        return opaqueType(context.checker.typeToString(type, context.location));
    }

    context.ancestors.add(type);
    const expandedType = expandedTypeFromChecker(type, context);
    context.ancestors.delete(type);
    return expandedType;
}

function createCheckerContext(
    checker: ts.TypeChecker,
    location: ts.Node,
): CheckerContext {
    return {
        checker,
        location,
        ancestors: new Set(),
        depth: 0,
    };
}

export function typeFromCheckerAtLocation(
    node: ts.Node,
    checker: ts.TypeChecker,
): TypeNode {
    const type = checker.getTypeAtLocation(node);
    return typeFromChecker(type, createCheckerContext(checker, node));
}

export function returnTypeFromChecker(
    signature: ts.Signature,
    checker: ts.TypeChecker,
    location: ts.Node,
): TypeNode {
    const returnType = signature.getReturnType();
    return typeFromChecker(returnType, createCheckerContext(checker, location));
}
