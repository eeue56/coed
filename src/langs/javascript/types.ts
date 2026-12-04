export type NumberExpression = { kind: "NumberExpression"; value: number };

export type StringExpression = { kind: "StringExpression"; value: string };

export type PrimitiveType = {
    kind: "PrimitiveType";
    name: string;
};

export type FixedType = {
    kind: "FixedType";
    value: string | number | boolean | null;
    source?: string;
};

export type TypeReference = {
    kind: "TypeReference";
    name: string;
    typeArguments: TypeNode[];
};

export type GenericType = {
    kind: "GenericType";
    name: string;
    constraint?: TypeNode;
    defaultType?: TypeNode;
};

export type TypeRecordProperty = {
    name: string;
    type: TypeNode;
    optional: boolean;
    readonly: boolean;
};

export type TypeRecord = {
    kind: "TypeRecord";
    properties: TypeRecordProperty[];
};

export type Union = { kind: "Union"; types: TypeNode[] };
export type Intersection = { kind: "Intersection"; types: TypeNode[] };
export type ArrayType = { kind: "ArrayType"; elementType: TypeNode };
export type TupleTypeElement = {
    type: TypeNode;
    name?: string;
    optional: boolean;
    rest: boolean;
};
export type TupleType = {
    kind: "TupleType";
    elements: TupleTypeElement[];
};
export type FunctionTypeParameter = {
    name: string;
    type: TypeNode;
    optional: boolean;
    rest: boolean;
};
export type FunctionType = {
    kind: "FunctionType";
    parameters: FunctionTypeParameter[];
    returnType: TypeNode;
    typeParameters: GenericType[];
};
export type TypeOperator = {
    kind: "TypeOperator";
    operator: string;
    type: TypeNode;
};
export type IndexedAccessType = {
    kind: "IndexedAccessType";
    objectType: TypeNode;
    indexType: TypeNode;
};
export type ConditionalType = {
    kind: "ConditionalType";
    checkType: TypeNode;
    extendsType: TypeNode;
    trueType: TypeNode;
    falseType: TypeNode;
};
export type OpaqueType = { kind: "OpaqueType"; source: string };

export type TypeNode =
    | PrimitiveType
    | FixedType
    | TypeReference
    | GenericType
    | TypeRecord
    | Union
    | Intersection
    | ArrayType
    | TupleType
    | FunctionType
    | TypeOperator
    | IndexedAccessType
    | ConditionalType
    | OpaqueType;

export type TypeScriptType =
    | { kind: "nonNull" }
    | {
          kind: "as" | "assertion" | "satisfies";
          type: TypeNode;
      };

export type StringLiteralExpression = {
    kind: "StringLiteralExpression";
    values: Expression[];
};
export type TaggedTemplateExpression = {
    kind: "TaggedTemplateExpression";
    tag: ChainableExpression;
    template: StringLiteralExpression;
};
export type ArrayHole = { kind: "ArrayHole" };
export type ArrayExpression = {
    kind: "ArrayExpression";
    elements: (Expression | ArrayHole)[];
};
export type ObjectExpression = {
    kind: "ObjectExpression";
    properties: { [key: string]: Expression };
};
export type EqualityExpression = {
    kind: "EqualityExpression";
    left: Expression;
    right: Expression;
};
export type InequalityExpression = {
    kind: "InequalityExpression";
    left: Expression;
    right: Expression;
};

export type LessThanExpression = {
    kind: "LessThanExpression";
    left: Expression;
    right: Expression;
};

export type InExpression = {
    kind: "InExpression";
    left: Expression;
    right: Expression;
};

export type MoreThanExpression = {
    kind: "MoreThanExpression";
    left: Expression;
    right: Expression;
};

export type LessThanOrEqualExpression = {
    kind: "LessThanOrEqualExpression";
    left: Expression;
    right: Expression;
};

export type MoreThanOrEqualExpression = {
    kind: "MoreThanOrEqualExpression";
    left: Expression;
    right: Expression;
};

export type IncrementExpression = {
    kind: "IncrementExpression";
    variable: string | AssignmentTarget;
};

export type DecrementExpression = {
    kind: "DecrementExpression";
    variable: string | AssignmentTarget;
};

export type IncreaseExpression = {
    kind: "IncreaseExpression";
    variable: string | AssignmentTarget;
    amount: Expression;
};

export type DecreaseExpression = {
    kind: "DecreaseExpression";
    variable: string | AssignmentTarget;
    amount: Expression;
};

export type NegationExpression = {
    kind: "NegationExpression";
    value: Expression;
};

export type PrefixIncrementExpression = {
    kind: "PrefixIncrementExpression";
    variable: string | AssignmentTarget;
};

export type PrefixDecrementExpression = {
    kind: "PrefixDecrementExpression";
    variable: string | AssignmentTarget;
};

export type LooseEqualityExpression = {
    kind: "LooseEqualityExpression";
    left: Expression;
    right: Expression;
};

export type LooseInequalityExpression = {
    kind: "LooseInequalityExpression";
    left: Expression;
    right: Expression;
};

// A method, getter or setter inside an object literal, stored under `name`, `get name` or `set name`.
export type ObjectMemberExpression = {
    kind: "ObjectMemberExpression";
    memberKind: "method" | "get" | "set";
    name: string;
    isAsync: boolean;
    isGenerator?: boolean;
    parameters: string[];
    restParameterIndex?: number;
    parameterTypeAnnotations?: (TypeNode | null)[];
    parameterInferredTypes?: (TypeNode | null)[];
    returnTypeAnnotation?: TypeNode;
    returnInferredType?: TypeNode;
    typeParameters?: GenericType[];
    body: Ast[];
};

export type AssignmentTarget =
    NameLookupExpression | ObjectPropertyExpression | ArrayAccessExpression;

export type AssignmentExpression = {
    kind: "AssignmentExpression";
    operator?:
        | "&&="
        | "||="
        | "??="
        | "&="
        | "|="
        | "^="
        | "*="
        | "/="
        | "%="
        | "**="
        | "<<="
        | ">>="
        | ">>>=";
    target: ForDestructuringTarget;
    value: Expression;
};

export type ArrowFunctionExpression = {
    kind: "ArrowFunctionExpression";
    isAsync: boolean;
    parameters: string[];
    restParameterIndex?: number;
    parameterTypeAnnotations?: (TypeNode | null)[];
    parameterInferredTypes?: (TypeNode | null)[];
    returnTypeAnnotation?: TypeNode;
    returnInferredType?: TypeNode;
    typeParameters?: GenericType[];
    body: Ast[] | Expression;
};

export type FunctionExpression = Omit<
    ArrowFunctionExpression,
    "kind" | "body"
> & {
    kind: "FunctionExpression";
    name: string | null;
    isGenerator?: boolean;
    body: Ast[];
};

export type ThisExpression = {
    kind: "ThisExpression";
};

export type SuperExpression = {
    kind: "SuperExpression";
};

export type AwaitExpression = {
    kind: "AwaitExpression";
    value: Expression;
};

export type YieldExpression = {
    kind: "YieldExpression";
    value: Expression | null;
    isDelegated?: boolean;
};

export type ConditionalExpression = {
    kind: "ConditionalExpression";
    condition: Expression;
    whenTrue: Expression;
    whenFalse: Expression;
};

export type ModuloExpression = {
    kind: "ModuloExpression";
    left: Expression;
    right: Expression;
};

export type BitwiseOperator = "&" | "|" | "^" | "<<" | ">>" | ">>>" | "**";

// Bitwise and exponent operators, which share one node shape.
export type BitwiseExpression = {
    kind: "BitwiseExpression";
    operator: BitwiseOperator;
    left: Expression;
    right: Expression;
};

export type InstanceOfExpression = {
    kind: "InstanceOfExpression";
    left: Expression;
    right: Expression;
};

export type UnaryExpression = {
    kind: "UnaryExpression";
    operator: "-" | "+" | "~" | "typeof" | "void" | "delete";
    value: Expression;
};

// Keeps source parentheses where an expression is used as a member/call target.
// `[key]: value` inside an object literal, stored under a synthetic `[N]` property name.
export type ComputedPropertyExpression = {
    kind: "ComputedPropertyExpression";
    key: Expression;
    value: Expression;
};

export type ParenthesizedExpression = {
    kind: "ParenthesizedExpression";
    value: Expression;
};

export type NullishCoalescingExpression = {
    kind: "NullishCoalescingExpression";
    left: Expression;
    right: Expression;
};

export type RegexExpression = {
    kind: "RegexExpression";
    // Raw literal text including slashes and flags, e.g. `/a+/gi`.
    source: string;
};

export type SpreadExpression = {
    kind: "SpreadExpression";
    value: Expression;
};

export type NewExpression = {
    kind: "NewExpression";
    callee: Expression;
    arguments: Expression[];
};

export type ImportExpression = {
    kind: "ImportExpression";
    source: Expression;
};

// A call whose target is not a plain name, e.g. `(() => {})()` or `fn()()`.
export type CallExpression = {
    kind: "CallExpression";
    callee: ChainableExpression;
    arguments: Expression[];
    optional?: boolean;
};

export type CommaExpression = {
    kind: "CommaExpression";
    left: Expression;
    right: Expression;
};

export type FunctionCallExpression = {
    kind: "FunctionCallExpression";
    functionName: string;
    arguments: Expression[];
    optional?: boolean;
};

export type NameLookupExpression = {
    kind: "NameLookupExpression";
    name: string;
};

export type ChainableExpression =
    | NameLookupExpression
    | CallExpression
    | ThisExpression
    | SuperExpression
    | NewExpression
    | FunctionCallExpression
    | TaggedTemplateExpression
    | ObjectPropertyExpression
    | ObjectMethodCallExpression
    | ArrayAccessExpression
    | StringExpression
    | StringLiteralExpression
    | RegexExpression
    | ParenthesizedExpression
    | ArrayExpression;

export type ObjectPropertyExpression = {
    kind: "ObjectPropertyExpression";
    object: ChainableExpression;
    property: NameLookupExpression | StringLiteralExpression;
    optional?: boolean;
};

export type ObjectMethodCallExpression = {
    kind: "ObjectMethodCallExpression";
    object: ChainableExpression;
    method: NameLookupExpression | StringLiteralExpression;
    arguments: Expression[];
    optional?: boolean;
    optionalCall?: boolean;
};

export type ArrayAccessExpression = {
    kind: "ArrayAccessExpression";
    array: ChainableExpression;
    index: Expression;
    optional?: boolean;
};

export type AdditionExpression = {
    kind: "AdditionExpression";
    left: Expression;
    right: Expression;
};

export type SubtractionExpression = {
    kind: "SubtractionExpression";
    left: Expression;
    right: Expression;
};

export type MultiplicationExpression = {
    kind: "MultiplicationExpression";
    left: Expression;
    right: Expression;
};

export type DivisionExpression = {
    kind: "DivisionExpression";
    left: Expression;
    right: Expression;
};

export type AndExpression = {
    kind: "AndExpression";
    left: Expression;
    right: Expression;
};

export type OrExpression = {
    kind: "OrExpression";
    left: Expression;
    right: Expression;
};

export type NullExpression = { kind: "NullExpression" };
export type BooleanExpression = { kind: "BooleanExpression"; value: boolean };

export type Expression = (
    | NumberExpression
    | StringExpression
    | ArrayExpression
    | ObjectExpression
    | EqualityExpression
    | InequalityExpression
    | LessThanExpression
    | InExpression
    | MoreThanExpression
    | LessThanOrEqualExpression
    | MoreThanOrEqualExpression
    | IncrementExpression
    | DecrementExpression
    | IncreaseExpression
    | DecreaseExpression
    | NegationExpression
    | PrefixIncrementExpression
    | PrefixDecrementExpression
    | LooseEqualityExpression
    | LooseInequalityExpression
    | ObjectMemberExpression
    | AssignmentExpression
    | ArrowFunctionExpression
    | FunctionExpression
    | ClassExpression
    | ThisExpression
    | SuperExpression
    | AwaitExpression
    | YieldExpression
    | ConditionalExpression
    | RegexExpression
    | NullishCoalescingExpression
    | ModuloExpression
    | InstanceOfExpression
    | BitwiseExpression
    | UnaryExpression
    | ParenthesizedExpression
    | ComputedPropertyExpression
    | SpreadExpression
    | NewExpression
    | ImportExpression
    | NullExpression
    | BooleanExpression
    | StringLiteralExpression
    | TaggedTemplateExpression
    | FunctionCallExpression
    | CallExpression
    | CommaExpression
    | NameLookupExpression
    | ObjectPropertyExpression
    | ObjectMethodCallExpression
    | ArrayAccessExpression
    | AdditionExpression
    | SubtractionExpression
    | MultiplicationExpression
    | DivisionExpression
    | AndExpression
    | OrExpression
) &
    NodeTypeInfo;

export type JsDoc = {
    jsDoc: string[];
};

export type LetStatement = JsDoc & {
    kind: "LetStatement";
    name: string;
    value: Expression;
    typeAnnotation?: TypeNode;
};

export type LetListStatement = JsDoc & {
    kind: "LetListStatement";
    names: string[];
    typeAnnotations?: (TypeNode | null)[];
    declarationKind?: "const" | "var";
    initializers?: { value?: Expression }[];
};

export type ConstStatement = JsDoc & {
    kind: "ConstStatement";
    name: string;
    value: Expression;
    typeAnnotation?: TypeNode;
};

export type BlockStatement = {
    kind: "BlockStatement";
    body: Ast[];
};

export type LabeledStatement = {
    kind: "LabeledStatement";
    label: string;
    body: Ast[];
};

export type IfStatement = {
    kind: "IfStatement";
    condition: Expression;
    thenBranch: Ast[];
    elseIf?: IfStatement;
    elseBranch?: Ast[];
};

export type ForLoopBinding = {
    declarationKind: "let" | "const";
    name: string;
};

export type ForDestructuringElement = {
    target: ForDestructuringTarget;
    defaultValue?: Expression;
    rest?: boolean;
};

export type ForArrayHole = { kind: "ForArrayHole" };
export type ForArrayPatternElement = ForDestructuringElement | ForArrayHole;

export type ForArrayPattern = {
    kind: "ForArrayPattern";
    elements: ForArrayPatternElement[];
};

export type ForDestructuringProperty = {
    key: string | Expression | null;
    element: ForDestructuringElement;
};

export type ForObjectPattern = {
    kind: "ForObjectPattern";
    properties: ForDestructuringProperty[];
};

export type ForDestructuringPattern = ForArrayPattern | ForObjectPattern;
export type ForDestructuringTarget = AssignmentTarget | ForDestructuringPattern;

export function isForDestructuringPattern(
    target: ForDestructuringTarget,
): target is ForDestructuringPattern {
    return (
        target.kind === "ForArrayPattern" || target.kind === "ForObjectPattern"
    );
}

export function isForArrayHole(
    element: ForArrayPatternElement,
): element is ForArrayHole {
    return "kind" in element;
}

export type ForDestructuringBinding = {
    declarationKind: "let" | "const" | "var";
    pattern: ForDestructuringPattern;
};

export type DestructuringDeclaration = {
    kind: "DestructuringDeclaration";
    declarationKind: "let" | "const" | "var";
    pattern: ForDestructuringPattern;
    value: Expression;
};

export type ClassicForLoopInit = {
    kind: "ForLoopInit";
    declarationKind: "let" | "const";
    declarations: {
        name: string;
        value?: Expression;
        typeAnnotation?: TypeNode;
    }[];
};

export type ClassicForLoop = {
    kind: "ClassicForLoop";
    init:
        LetStatement | ConstStatement | ClassicForLoopInit | Expression | null;
    condition: Expression | null;
    increment: Expression | null;
    body: Ast[];
};

export type ForInOfLoop = {
    kind: "ForInOfLoop";
    init: ForLoopBinding | ForDestructuringBinding | ForDestructuringTarget;
    operator: "in" | "of";
    await?: boolean;
    iterable: Expression;
    body: Ast[];
};

export type ForLoop = ClassicForLoop | ForInOfLoop;

export type DoWhileLoop = {
    kind: "DoWhileLoop";
    condition: Expression;
    body: Ast[];
};

export type FunctionDeclaration = JsDoc & {
    kind: "FunctionDeclaration";
    isAsync: boolean;
    isGenerator?: boolean;
    name: string;
    parameters: string[];
    restParameterIndex?: number;
    parameterTypeAnnotations?: (TypeNode | null)[];
    parameterInferredTypes?: (TypeNode | null)[];
    returnTypeAnnotation?: TypeNode;
    returnInferredType?: TypeNode;
    typeParameters?: GenericType[];
    variableDeclarationKind?: "let" | "const";
    variableTypeAnnotation?: TypeNode;
    variableIsArrowFunction?: boolean;
    body: Ast[];
};

export type ClassDeclaration = JsDoc & {
    kind: "ClassDeclaration";
    name: string;
    superClass: Expression | null;
    superTypeArguments?: TypeNode[];
    typeParameters?: GenericType[];
    implementsTypes?: TypeNode[];
    body: Ast[];
};

export type ClassExpression = Omit<ClassDeclaration, "kind" | "name"> & {
    kind: "ClassExpression";
    name: string | null;
};

export type InterfaceDeclaration = JsDoc & {
    kind: "InterfaceDeclaration";
    name: string;
    typeParameters: GenericType[];
    extends: TypeNode[];
    members: TypeRecordProperty[];
};

export type TypeAliasDeclaration = JsDoc & {
    kind: "TypeAliasDeclaration";
    name: string;
    typeParameters: GenericType[];
    type: TypeNode;
};

export type EnumMember = {
    name: string;
    initializer: string | null;
};

export type EnumDeclaration = JsDoc & {
    kind: "EnumDeclaration";
    name: string;
    isConst: boolean;
    members: EnumMember[];
};

export type TypeScriptClassMember = JsDoc & {
    kind: "TypeScriptClassMember";
    source: string;
};

export type DecoratedDeclaration = JsDoc & {
    kind: "DecoratedDeclaration";
    decorators: string[];
    declaration: Ast;
};

export type ReturnStatement = {
    kind: "ReturnStatement";
    value: Expression | null;
};

export type ContinueStatement = {
    kind: "ContinueStatement";
    label?: string;
};

export type BreakStatement = {
    kind: "BreakStatement";
    label?: string;
};

export type ThrowStatement = {
    kind: "ThrowStatement";
    value: Expression;
};

export type TryCatchStatement = {
    kind: "TryCatchStatement";
    catchParameter: string;
    tryBlock: Ast[];
    catchBlock: Ast[];
};

export type TryFinallyStatement = {
    kind: "TryFinallyStatement";
    tryBlock: Ast[];
    catchParameter: string | null;
    catchBlock: Ast[] | null;
    finallyBlock: Ast[];
};

export type ImportNamespaceStatement = {
    kind: "ImportNamespaceStatement";
    name: string;
    source: string;
};

export type ImportStatement = {
    kind: "ImportStatement";
    defaultImport: string | null;
    namedImports: string[];
    source: string;
};

export type ExportDeclarationStatement = JsDoc & {
    kind: "ExportDeclarationStatement";
    declaration:
        | LetStatement
        | LetListStatement
        | ConstStatement
        | DestructuringDeclaration
        | FunctionDeclaration
        | ClassDeclaration
        | InterfaceDeclaration
        | TypeAliasDeclaration
        | EnumDeclaration
        | DecoratedDeclaration;
};

export type ExportNamedStatement = {
    kind: "ExportNamedStatement";
    names: string[];
};

// `names` is null for `export * from`.
export type ExportFromStatement = {
    kind: "ExportFromStatement";
    names: string[] | null;
    source: string;
};

export type ExportDefaultStatement = JsDoc & {
    kind: "ExportDefaultStatement";
    value: Expression | FunctionDeclaration | ClassDeclaration;
};

/**
 * e.g
 *
 * ```
 * main();
 * ```
 */
export type LineTerminatedExpression = {
    kind: "LineTerminatedExpression";
    expressions: Expression[];
};

export type NodeTypeInfo = {
    typeAnnotation?: TypeNode;
    inferredType?: TypeNode;
    typeScriptTypes?: TypeScriptType[];
};

export type Ast = (
    | LetStatement
    | LetListStatement
    | BlockStatement
    | LabeledStatement
    | IfStatement
    | ForLoop
    | DoWhileLoop
    | FunctionDeclaration
    | ClassDeclaration
    | InterfaceDeclaration
    | TypeAliasDeclaration
    | EnumDeclaration
    | TypeScriptClassMember
    | DecoratedDeclaration
    | ConstStatement
    | DestructuringDeclaration
    | ReturnStatement
    | ContinueStatement
    | BreakStatement
    | ThrowStatement
    | TryCatchStatement
    | TryFinallyStatement
    | ImportStatement
    | ImportNamespaceStatement
    | ExportDeclarationStatement
    | ExportNamedStatement
    | ExportFromStatement
    | ExportDefaultStatement
    | LineTerminatedExpression
) &
    NodeTypeInfo;

export function isExpression(node: unknown): node is Expression {
    if (
        !node ||
        typeof node !== "object" ||
        typeof (node as JsNode).kind === "undefined"
    ) {
        return false;
    }

    const kind = (node as JsNode).kind;

    switch (kind as Expression["kind"]) {
        case "NumberExpression":
        case "StringExpression":
        case "ArrayExpression":
        case "ObjectExpression":
        case "EqualityExpression":
        case "InequalityExpression":
        case "LessThanExpression":
        case "InExpression":
        case "MoreThanExpression":
        case "LessThanOrEqualExpression":
        case "MoreThanOrEqualExpression":
        case "IncrementExpression":
        case "DecrementExpression":
        case "IncreaseExpression":
        case "DecreaseExpression":
        case "NegationExpression":
        case "PrefixIncrementExpression":
        case "PrefixDecrementExpression":
        case "LooseEqualityExpression":
        case "LooseInequalityExpression":
        case "ObjectMemberExpression":
        case "AssignmentExpression":
        case "ArrowFunctionExpression":
        case "FunctionExpression":
        case "ClassExpression":
        case "ThisExpression":
        case "SuperExpression":
        case "AwaitExpression":
        case "YieldExpression":
        case "ConditionalExpression":
        case "RegexExpression":
        case "NullishCoalescingExpression":
        case "ModuloExpression":
        case "InstanceOfExpression":
        case "BitwiseExpression":
        case "UnaryExpression":
        case "ParenthesizedExpression":
        case "ComputedPropertyExpression":
        case "SpreadExpression":
        case "NewExpression":
        case "ImportExpression":
        case "NullExpression":
        case "BooleanExpression":
        case "StringLiteralExpression":
        case "TaggedTemplateExpression":
        case "FunctionCallExpression":
        case "CallExpression":
        case "CommaExpression":
        case "NameLookupExpression":
        case "ObjectPropertyExpression":
        case "ObjectMethodCallExpression":
        case "ArrayAccessExpression":
        case "AdditionExpression":
        case "SubtractionExpression":
        case "MultiplicationExpression":
        case "DivisionExpression":
        case "AndExpression":
        case "OrExpression":
            return true;
    }
}

export function isAst(node: unknown): node is Ast {
    if (
        !node ||
        typeof node !== "object" ||
        typeof (node as JsNode).kind === "undefined"
    ) {
        return false;
    }
    const kind = (node as JsNode).kind;

    switch (kind as Ast["kind"]) {
        case "LetStatement":
        case "LetListStatement":
        case "ConstStatement":
        case "DestructuringDeclaration":
        case "BlockStatement":
        case "LabeledStatement":
        case "IfStatement":
        case "ClassicForLoop":
        case "ForInOfLoop":
        case "DoWhileLoop":
        case "FunctionDeclaration":
        case "ClassDeclaration":
        case "InterfaceDeclaration":
        case "TypeAliasDeclaration":
        case "EnumDeclaration":
        case "TypeScriptClassMember":
        case "DecoratedDeclaration":
        case "ReturnStatement":
        case "ContinueStatement":
        case "BreakStatement":
        case "ThrowStatement":
        case "TryCatchStatement":
        case "TryFinallyStatement":
        case "ImportStatement":
        case "ImportNamespaceStatement":
        case "ExportDeclarationStatement":
        case "ExportNamedStatement":
        case "ExportFromStatement":
        case "ExportDefaultStatement":
        case "LineTerminatedExpression":
            return true;
        default:
            return false;
    }
}

export function isDeclaration(
    node: JsNode,
): node is
    | FunctionDeclaration
    | LetStatement
    | LetListStatement
    | ConstStatement
    | DestructuringDeclaration
    | ClassDeclaration
    | InterfaceDeclaration
    | TypeAliasDeclaration
    | EnumDeclaration
    | DecoratedDeclaration {
    const kind = node.kind;
    return (
        kind === "FunctionDeclaration" ||
        kind === "LetStatement" ||
        kind === "LetListStatement" ||
        kind === "ConstStatement" ||
        kind === "DestructuringDeclaration" ||
        kind === "ClassDeclaration" ||
        kind === "InterfaceDeclaration" ||
        kind === "TypeAliasDeclaration" ||
        kind === "EnumDeclaration" ||
        kind === "DecoratedDeclaration"
    );
}

export function isJsNode(node: unknown): node is JsNode {
    return isAst(node) || isExpression(node);
}

export type JsNode = Ast | Expression;

export type Program = JsNode[];

export type Purity = "Pure" | "ModifiesInputs" | "HasSideEffects";
