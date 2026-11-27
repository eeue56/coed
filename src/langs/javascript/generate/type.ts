import type {
    ConditionalType,
    FunctionType,
    FunctionTypeParameter,
    GenericType,
    IndexedAccessType,
    Intersection,
    TupleType,
    TupleTypeElement,
    TypeNode,
    TypeOperator,
    TypeRecord,
    TypeRecordProperty,
    TypeReference,
    Union,
} from "../types.ts";

function renderFunctionParameter(parameter: FunctionTypeParameter): string {
    const rest = parameter.rest ? "..." : "";
    const optional = parameter.optional ? "?" : "";
    return `${rest}${parameter.name}${optional}: ${renderType(parameter.type)}`;
}

function renderFunctionParameters(parameters: FunctionTypeParameter[]): string {
    return parameters.map(renderFunctionParameter).join(", ");
}

function renderTypeParameterList(parameters: GenericType[]): string {
    return parameters.map(renderTypeParameter).join(", ");
}

function renderTypeReference(type: TypeReference): string {
    if (type.typeArguments.length === 0) return type.name;
    return `${type.name}<${type.typeArguments.map(renderType).join(", ")}>`;
}

function renderTypeRecordProperty(property: TypeRecordProperty): string {
    const readonly = property.readonly ? "readonly " : "";
    const optional = property.optional ? "?" : "";
    return `${readonly}${property.name}${optional}: ${renderType(property.type)};`;
}

function renderTypeRecord(type: TypeRecord): string {
    if (type.properties.length === 0) return "{}";
    const properties = type.properties.map(renderTypeRecordProperty).join(" ");
    return `{ ${properties} }`;
}

function renderUnion(type: Union): string {
    return type.types.map(renderType).join(" | ");
}

function renderIntersection(type: Intersection): string {
    return type.types.map(renderType).join(" & ");
}

function arrayElementNeedsParentheses(type: TypeNode): boolean {
    return (
        type.kind === "Union" ||
        type.kind === "Intersection" ||
        type.kind === "FunctionType"
    );
}

function renderArrayType(type: TypeNode): string {
    const element = renderType(type);
    const grouped = arrayElementNeedsParentheses(type)
        ? `(${element})`
        : element;
    return `${grouped}[]`;
}

function renderTupleElement(element: TupleTypeElement): string {
    const rest = element.rest ? "..." : "";
    const name = element.name
        ? `${element.name}${element.optional ? "?" : ""}: `
        : "";
    const optional = element.optional && !element.name ? "?" : "";
    return `${rest}${name}${renderType(element.type)}${optional}`;
}

function renderTupleType(type: TupleType): string {
    const elements = type.elements.map(renderTupleElement).join(", ");
    return `[${elements}]`;
}

function renderFunctionType(type: FunctionType): string {
    const typeParameters =
        type.typeParameters.length > 0
            ? `<${renderTypeParameterList(type.typeParameters)}>`
            : "";
    const parameters = renderFunctionParameters(type.parameters);
    const returnType = renderType(type.returnType);
    return `${typeParameters}(${parameters}) => ${returnType}`;
}

function renderTypeOperator(type: TypeOperator): string {
    return `${type.operator} ${renderType(type.type)}`;
}

function renderIndexedAccessType(type: IndexedAccessType): string {
    return `${renderType(type.objectType)}[${renderType(type.indexType)}]`;
}

function renderConditionalType(type: ConditionalType): string {
    const check = renderType(type.checkType);
    const constraint = renderType(type.extendsType);
    const whenTrue = renderType(type.trueType);
    const whenFalse = renderType(type.falseType);
    return `${check} extends ${constraint} ? ${whenTrue} : ${whenFalse}`;
}

export function renderTypeParameter(parameter: GenericType): string {
    const constraint = parameter.constraint
        ? ` extends ${renderType(parameter.constraint)}`
        : "";
    const defaultType = parameter.defaultType
        ? ` = ${renderType(parameter.defaultType)}`
        : "";
    return `${parameter.name}${constraint}${defaultType}`;
}

export function renderType(type: TypeNode): string {
    switch (type.kind) {
        case "PrimitiveType":
        case "GenericType":
            return type.name;
        case "FixedType":
            return type.source ?? JSON.stringify(type.value);
        case "TypeReference":
            return renderTypeReference(type);
        case "TypeRecord":
            return renderTypeRecord(type);
        case "Union":
            return renderUnion(type);
        case "Intersection":
            return renderIntersection(type);
        case "ArrayType":
            return renderArrayType(type.elementType);
        case "TupleType":
            return renderTupleType(type);
        case "FunctionType":
            return renderFunctionType(type);
        case "TypeOperator":
            return renderTypeOperator(type);
        case "IndexedAccessType":
            return renderIndexedAccessType(type);
        case "ConditionalType":
            return renderConditionalType(type);
        case "OpaqueType":
            return type.source;
    }
}
