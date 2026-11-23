import type { FilterResult, FilterRule } from "./types.ts";

export function escapeHtml(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

/**
 * If a replacer exists, return that value
 * otherwise return nothing
 *
 * With error reason
 *
 * todo: could possibly clean up all filter apis to use this helper
 */

export function returnReplacerOrEmptyList<a>(
    filterRule: FilterRule<a>,
    value: a,
): FilterResult<a[], a> {
    if (filterRule.replacer) {
        return {
            value: [filterRule.replacer(value)],
            errors: [{ context: value, message: filterRule.reason }],
        };
    }
    return {
        value: [],
        errors: [{ context: value, message: filterRule.reason }],
    };
}
