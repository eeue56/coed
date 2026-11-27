import ts from "typescript";

export function isTypeSyntaxExpression(
    node: ts.Node,
): node is
    | ts.AsExpression
    | ts.TypeAssertion
    | ts.SatisfiesExpression
    | ts.NonNullExpression {
    return (
        ts.isAsExpression(node) ||
        ts.isTypeAssertionExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isNonNullExpression(node)
    );
}
