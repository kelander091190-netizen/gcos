import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

describe('PaymentInternalController DI import guard', () => {
  it('keeps PaymentIntakeService as a runtime value import', () => {
    const file = resolve(process.cwd(), 'src/payment-intake/payment-internal.controller.ts');
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

    const imports = source.statements.filter(
      (node): node is ts.ImportDeclaration =>
        ts.isImportDeclaration(node) &&
        node.moduleSpecifier.getText(source).includes('./payment-intake.service'),
    );
    expect(imports).toHaveLength(1);

    const clause = imports[0].importClause;
    expect(clause).toBeDefined();
    expect(clause?.isTypeOnly).not.toBe(true);

    const named = clause?.namedBindings;
    expect(named && ts.isNamedImports(named)).toBe(true);
    if (named && ts.isNamedImports(named)) {
      const binding = named.elements.find(
        (element) => element.name.text === 'PaymentIntakeService',
      );
      expect(binding).toBeDefined();
      expect(binding?.isTypeOnly).not.toBe(true);
    }
  });
});
