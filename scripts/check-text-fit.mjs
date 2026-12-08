// Text that can be cut or overflow (#125): every label()/drawText() of a text that isn't fixed (a
// string literal, or a union of them the type checker can tell) must give a maxWidth, so the kit can
// fit it (smaller, then an ellipsis). Lists the calls that don't; exits 1 when there's any, so CI
// keeps it at zero.
//
//   node scripts/check-text-fit.mjs
//
// A text that can't grow (a number, a counter) is marked where it's drawn with a comment ending the
// line before or the call's own line: `// fits: <why>`.
import ts from 'typescript';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const configPath = path.join(root, 'tsconfig.app.json');
const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
const program = ts.createProgram(config.fileNames, config.options);
const checker = program.getTypeChecker();

/** The text argument's index for each drawing function. */
const TEXT_ARG = { label: 1, drawText: 2 };

/** A type that can only be fixed strings: a string literal, or a union of them. */
function fixed(type) {
  if (type.isUnion()) return type.types.every(fixed);
  return type.isStringLiteral();
}

/** The kit's own label() or drawText() (not another function of the same name). */
function isKit(identifier) {
  let symbol = checker.getSymbolAtLocation(identifier);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const file = symbol?.declarations?.[0]?.getSourceFile().fileName ?? '';
  return /core\/gl\/(ui\/retro-kit|canvas-ui)\.ts$/.test(file);
}

function hasMaxWidth(options) {
  return !!options && ts.isObjectLiteralExpression(options) && options.properties.some((p) => p.name && p.name.getText() === 'maxWidth');
}

const found = [];
for (const file of program.getSourceFiles()) {
  if (file.isDeclarationFile || !file.fileName.startsWith(path.join(root, 'src').replace(/\\/g, '/')) || file.fileName.endsWith('.spec.ts') || file.fileName.includes('/gl-kit-screen/')) continue; // the kit's own dev showcase
  const text = file.getFullText();
  const lines = text.split('\n');
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text in TEXT_ARG && isKit(node.expression)) {
      const index = TEXT_ARG[node.expression.text];
      const value = node.arguments[index];
      const options = node.arguments[index + 5];
      if (value && !hasMaxWidth(options) && !fixed(checker.getTypeAtLocation(value))) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart());
        const marked = [lines[line - 1] ?? '', ...lines.slice(line, file.getLineAndCharacterOfPosition(node.getEnd()).line + 1)].some((l) => /\/\/ fits: \S/.test(l));
        if (!marked) found.push(`${path.relative(root, file.fileName)}:${line + 1}  ${value.getText().slice(0, 70)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
}

if (found.length) {
  console.log(`${found.length} text(s) drawn without a maxWidth (give one, or mark a text that can't grow with "// fits: <why>"):\n`);
  console.log(found.join('\n'));
  process.exit(1);
}
console.log('Every text that can grow has a maxWidth.');
