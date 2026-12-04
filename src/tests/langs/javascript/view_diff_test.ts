import { strict as assert } from "assert";
import * as fs from "fs";
import { join } from "path";
import { flatRender } from "../../../coed.ts";
import { diff as javascriptDiff } from "../../../langs/javascript/diff.ts";
import { javascript } from "../../../langs/javascript/index.ts";
import type { Program } from "../../../langs/javascript/types.ts";
import type { Diff } from "../../../langs/types.ts";

const quizScriptPath = join(
    process.cwd(),
    "src/tests/langs/real_examples/dinosaur_quiz/web/script.js",
);

function parseProgram(input: string): Program {
    const parsed = javascript.parse(input);

    if (parsed.kind !== "Ok") {
        throw new Error(parsed.error);
    }

    return parsed.value;
}

function renderDiff(diff: Diff<Program>): string {
    return flatRender(javascript.viewDiff(diff));
}

function modifiedQuizScript(original: string): string {
    return original
        .replace('answer: "Triceratops",', 'answer: "Stegosaurus",')
        .replace(
            'q: "Which dinosaur had a long neck?",',
            'q: "Which dinosaur had large back plates?",',
        )
        .replace('"Spinosaurus"', '"Diplodocus"');
}

export function testViewDiffEmptyReturnsContainer() {
    const rendered = renderDiff({ diffs: [] });

    assert.strictEqual(rendered, '<div class="coed-view-diff"></div>');
}

export function testViewDiffHighlightsPrimitiveValueChange() {
    const removed = parseProgram("const count = 1;");
    const added = parseProgram("const count = 2;");

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->value",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(rendered.includes("0: const"), true);
    assert.strictEqual(rendered.includes("value: number"), true);
    assert.strictEqual(rendered.includes("value: 2 (was 1)"), true);
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">2</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-removed-highlight">1</span>'),
        true,
    );
}

export function testViewDiffRendersTaggedTemplateChanges() {
    const removed = parseProgram("const query = sql`select ${userId}`;");
    const added = parseProgram("const query = sql`select ${accountId}`;");

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->template->values->1->name",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">accountId</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-removed-highlight">userId</span>'),
        true,
    );
}

export function testViewDiffHighlightsObjectPropertyMapValueChange() {
    const removed = parseProgram('const data = { "a": 1, "b": 2 };');
    const added = parseProgram('const data = { "a": 1, "b": 3 };');

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->properties{b}->value",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(rendered.includes("properties{b}: number"), true);
    assert.strictEqual(rendered.includes("value: 3 (was 2)"), true);
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">3</span>'),
        true,
    );
}

export function testViewDiffHighlightsPropertyMapKeyWhenAdded() {
    const removed = parseProgram('const data = { "a": 1 };');
    const added = parseProgram('const data = { "a": 1, "b": 2 };');

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->properties{b}",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(rendered.includes("properties{b}: number"), true);
    assert.strictEqual(
        rendered.includes(
            'coed-view-diff-added-highlight">&quot;b&quot;</span>',
        ),
        true,
    );
}

export function testViewDiffHighlightsCorrectIdentifierOccurrence() {
    const removed = parseProgram("function sum(a, b) { let x = a + b; }");
    const added = parseProgram("function sum(a, b) { let x = a + c; }");

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->body->0->value->right->name",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes(
            'a + <span class="coed-view-diff-added-highlight">c</span>;',
        ),
        true,
    );
    assert.strictEqual(
        rendered.includes(
            'fun<span class="coed-view-diff-added-highlight">c</span>tion',
        ),
        false,
    );
}

export function testViewDiffHighlightsPropertyMapPrimitiveValueChange() {
    const removed = parseProgram('const payload = { "status": "draft" };');
    const added = parseProgram('const payload = { "status": "published" };');

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->properties{status}",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">published</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes(
            'coed-view-diff-added-highlight">&quot;status&quot;</span>',
        ),
        false,
    );
}

export function testViewDiffHighlightsRemovedPropertyMapKeyAndValue() {
    const removed = parseProgram(
        'const flags = { "legacy": true, "stable": true };',
    );
    const added = parseProgram('const flags = { "stable": true };');

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->properties{legacy}",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes(
            'coed-view-diff-removed-highlight">&quot;legacy&quot;: true</span>',
        ),
        true,
    );
}

export function testViewDiffHighlightsQuizAnswerChangeInNestedArray() {
    const removed = parseProgram(
        'const questions = [{ "q": "Which dinosaur had a long neck?", "options": ["Brachiosaurus", "Stegosaurus", "Spinosaurus"], "answer": "Brachiosaurus" }];',
    );
    const added = parseProgram(
        'const questions = [{ "q": "Which dinosaur had a long neck?", "options": ["Brachiosaurus", "Stegosaurus", "Spinosaurus"], "answer": "Stegosaurus" }];',
    );

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->elements->0->properties{answer}",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">Stegosaurus</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes(
            'coed-view-diff-removed-highlight">Brachiosaurus</span>',
        ),
        true,
    );
}

export function testViewDiffHighlightsCorrectRepeatedPropertyValue() {
    const removed = parseProgram(
        'const questions = [{ "q": "Which dinosaur was a herbivore?", "options": ["T. rex", "Triceratops", "Velociraptor"], "answer": "Triceratops" }];',
    );
    const added = parseProgram(
        'const questions = [{ "q": "Which dinosaur was a herbivore?", "options": ["T. rex", "Triceratops", "Velociraptor"], "answer": "Stegosaurus" }];',
    );

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->elements->0->properties{answer}",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes(
            '&quot;answer&quot;: &quot;<span class="coed-view-diff-added-highlight">Stegosaurus</span>&quot;',
        ),
        true,
    );
    assert.strictEqual(
        rendered.includes(
            '&quot;options&quot;: [&quot;T. rex&quot;, &quot;<span class="coed-view-diff-removed-highlight">Triceratops</span>&quot;, &quot;Velociraptor&quot;]',
        ),
        false,
    );
}

export function testViewDiffHighlightsDinoMovePowerChange() {
    const removed = parseProgram(
        'const moves = [{ "name": "Claw Slash", "power": 40, "accuracy": 0.9 }];',
    );
    const added = parseProgram(
        'const moves = [{ "name": "Claw Slash", "power": 50, "accuracy": 0.9 }];',
    );

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->elements->0->properties{power}->value",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(rendered.includes("properties{power}: number"), true);
    assert.strictEqual(rendered.includes("value: 50 (was 40)"), true);
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">50</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-removed-highlight">40</span>'),
        true,
    );
}

export function testViewDiffUsesFullRealExampleFileWithMultipleEntries() {
    const removedScript = fs.readFileSync(quizScriptPath, "utf-8");
    const addedScript = modifiedQuizScript(removedScript);

    const removed = parseProgram(removedScript);
    const added = parseProgram(addedScript);

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->elements->0->properties{answer}",
                removed,
                added,
            },
            {
                path: "0->value->elements->1->properties{q}",
                removed,
                added,
            },
            {
                path: "0->value->elements->1->properties{options}->elements->2->value",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">Stegosaurus</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes("Which dinosaur had large back plates?"),
        true,
    );
    assert.strictEqual(rendered.includes("Diplodocus"), true);
    assert.strictEqual(
        rendered.split('class="coed-view-diff-entry"').length - 1,
        2,
    );
}

export function testViewDiffCompactsMultipleObjectPropertyDiffsIntoSingleEntry() {
    const removed = parseProgram('const data = { "a": 1, "b": 2 };');
    const added = parseProgram('const data = { "a": 3, "b": 4 };');

    const rendered = renderDiff({
        diffs: [
            {
                path: "0->value->properties{a}->value",
                removed,
                added,
            },
            {
                path: "0->value->properties{b}->value",
                removed,
                added,
            },
        ],
    });

    assert.strictEqual(
        rendered.split('class="coed-view-diff-entry"').length - 1,
        1,
    );
    assert.strictEqual(rendered.includes("0: const"), true);
    assert.strictEqual(rendered.includes("value: object"), true);
    assert.strictEqual(rendered.includes("2 child changes compacted"), true);
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">3</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">4</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-removed-highlight">1</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-removed-highlight">2</span>'),
        true,
    );
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">const data = {'),
        false,
    );
    assert.strictEqual(rendered.includes("properties{a}"), false);
    assert.strictEqual(rendered.includes("properties{b}"), false);
}

export async function snapshotViewDiffCompactedJavascriptEntry() {
    const removed = parseProgram('const data = { "a": 1, "b": 2 };');
    const added = parseProgram('const data = { "a": 3, "b": 4 };');

    return renderDiff({
        diffs: [
            {
                path: "0->value->properties{a}->value",
                removed,
                added,
            },
            {
                path: "0->value->properties{b}->value",
                removed,
                added,
            },
        ],
    });
}

export function testViewDiffResolvesNonzeroIndexFromDiff() {
    const left = parseProgram("const a = 1;\nconst b = 1;");
    const right = parseProgram("const a = 1;\nconst b = 2;");

    const rendered = flatRender(
        javascript.viewDiff(javascriptDiff(left, right)),
    );

    assert.strictEqual(rendered.includes("(missing)"), false);
    assert.strictEqual(rendered.includes("value: 2 (was 1)"), true);
    assert.strictEqual(
        rendered.includes('coed-view-diff-added-highlight">2</span>'),
        true,
    );
}

export function testViewDiffRendersTrailingAdditionFromDiff() {
    const left = parseProgram("const a = 1;");
    const right = parseProgram("const a = 1;\nconst b = 2;");

    const rendered = flatRender(
        javascript.viewDiff(javascriptDiff(left, right)),
    );

    assert.strictEqual(rendered.includes("const b = 2;"), true);
    assert.strictEqual(rendered.includes("1: const"), true);
}

export function testViewDiffRendersTrailingRemovalFromDiff() {
    const left = parseProgram("const a = 1;\nconst b = 2;");
    const right = parseProgram("const a = 1;");

    const rendered = flatRender(
        javascript.viewDiff(javascriptDiff(left, right)),
    );

    assert.strictEqual(rendered.includes("const b = 2;"), true);
    assert.strictEqual(rendered.includes("1: "), true);
}
