## coed JS parsing

coed supports a subset of JavaScript to convert into a tree.

When a JavaScript feature is not supported in the subset, it will either be converted to an approved feature, or a specific error will be given detailing what to do instead.

Parsing uses the TypeScript compiler frontend, then converts supported syntax into Coed's smaller AST. `javascript.parse(source)` uses TypeScript syntax; `javascript.parseTypeScript(source, fileName)` selects `.ts`, `.tsx`, `.js`, or `.jsx` grammar from the filename. TypeScript inputs retain explicit types but are not semantically type-checked. JavaScript files are analyzed with the TypeScript checker and carry inferred types as structured `TypeNode` values where available. Generic parameters are normalized to lowercase alphabetic names (`a`, `b`, ...), with references renamed consistently. Compiler syntax errors and unsupported Coed constructs include source locations.

Function expressions use `FunctionExpression` nodes rather than arrow nodes, preserving their names, dynamic `this`, and `arguments`. Function-like nodes retain rest parameters via `restParameterIndex`. Optional accesses and calls retain `optional` flags; method calls use `optionalCall` for the call itself.
Class expressions use `ClassExpression` nodes, retaining optional names, heritage, and members in the same way as class declarations.

`javascript.generate(program)` emits JavaScript, removing type annotations and type-only declarations. `javascript.generateTypeScript(program)` emits TypeScript, preserving explicit annotations and using inferred JavaScript types where available.

### Transformations

Some accepted input is normalized into canonical subset nodes:

- `var foo = value;` becomes `let foo = value;`
- `var foo = undefined;` becomes `let foo = null;`
- `while (condition) { ... }` becomes a synthetic `for` loop
- `const name = (args) => expr;` becomes a named `function` declaration
- `let name = () => { ... };` becomes a named `function` declaration
- Type annotations, generic parameter declarations, and type assertions are retained in the AST
- `interface`, `type`, and `enum` declarations are retained as TypeScript-specific Coed nodes
- Class members not represented by the JavaScript AST, such as fields and decorated methods, retain their TypeScript source text
- JSDoc-style comments preceding declarations are retained in their `jsDoc` arrays and regenerated with the declaration; declarations without JSDoc have an empty array, and other comments are not retained

### Supported statements

- Standalone blocks (`{ ... }`), preserving their lexical scope
- Variable declarations:
    - `let name = expression;`
    - `const name = expression;`
    - Array and object destructuring declarations, including mixed declaration lists (`const [first, ...rest] = values;`)
    - Array and object destructuring assignments, including rest elements (`[first, ...rest] = values;`)
- Conditional statements:
    - `if (condition) { ... }`
    - `if (...) { ... } else { ... }`
    - `if (...) { ... } else if (...) { ... }`
- Loops:
    - `for (let i = init; condition; increment) { ... }`
    - `for (const item of items) { ... }` and `for (let key in object) { ... }`
    - `for (item of items) { ... }` and `for (object[key] in source) { ... }`, assigning to an existing variable or property
    - `for await (item of asyncItems) { ... }` inside async functions
- Function declarations:
    - `function name(a, b) { ... }`
    - Generator functions, including `yield` and `yield*`
    - Rest parameters (`function name(first, ...rest) { ... }`), including in function expressions, arrows, and methods
- Classes and methods:
    - `class Name extends Base { method() { ... } }`
- TypeScript declarations:
    - `interface Name { ... }`
    - `type Name = ...`
    - `enum Name { ... }`
- Decorators on classes and class members
- Control flow statements:
    - `return expression;` (only inside function bodies)
    - `return;` (only inside function bodies)
    - `break;` (only inside `for` loop bodies)
    - `continue;` (only inside `for` loop bodies)
    - `label: statement`, with labeled `break label;` and labeled loop `continue label;`

### Supported expressions

- Literals:
    - Numbers: `123`, `12.34`
    - Strings: `'text'`, `"text"`, `` `text` ``
    - Booleans: `true`, `false`
    - `null`
    - `undefined` (lowered to `NullExpression`)
- Identifiers: `name`
- Grouping: `(expression)`
- Arrays: `[a, b, c]`, including omitted elements (`[a,, c]`) represented as `ArrayHole` entries
- Objects:
    - `{ key: value }`
    - `{ "key": value }`
- Property/index access:
    - `obj.key`
    - `arr[0]`
    - `obj["key"]`
    - Optional chains: `obj?.key`, `obj?.[key]`, `fn?.()`, `obj?.method()`, `obj.method?.()`
- Function/method calls:
    - `fn(a, b)`
    - `obj.method(a)`
    - Regular and async function expressions, including named functions and IIFEs; regular functions retain dynamic `this` and their own `arguments`
    - Generator function expressions, including `yield` and `yield*`
- Class expressions, including anonymous and named classes and classes with `extends`
- Arithmetic binary operators:
    - `+`, `-`, `*`, `/`, `%`, `**`
- Comparison operators:
    - `==`, `!=`, `===`, `!==`, `<`, `>`, `<=`, `>=`, `in`, `instanceof`
- Logical operators:
    - `&&`, `||`, `??`, `!`
- Bitwise operators: `&`, `|`, `^`, `~`, `<<`, `>>`, `>>>`
- Assignment operators: `=`, `+=`, `-=`, `*=`, `/=`, `%=`, `**=`, `<<=`, `>>=`, `>>>=`, `&&=`, `||=`, `??=`, `&=`, `|=`, `^=`
- Prefix and postfix updates: `++`, `--`, including computed assignment targets
- Other expression operators: unary `+` and `-`, `typeof`, `void`, `delete`, conditional `?:`, and comma `,`

### Current subset limitations

- Explicitly rejected:
    - `with`, JSX expressions, and syntax without a corresponding Coed AST shape
    - Namespace imports, aliased imports/exports, and re-exports
- Interfaces and type aliases are represented with structured type nodes: enum initializers and unsupported class members are retained as source text
- Decorated classes are represented by a wrapper node; decorated class members are retained as source text
- JavaScript inference uses TypeScript's checker with the current source file and its resolvable imports; it does not load a project's `tsconfig.json`
- Inferred types may be broad (for example `any`) when JavaScript provides insufficient information
