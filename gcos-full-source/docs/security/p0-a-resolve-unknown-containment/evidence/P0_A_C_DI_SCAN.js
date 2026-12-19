#!/usr/bin/env node
/* Full API AST scan for type-only constructor injection without @Inject. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(process.argv[2] || 'apps/api/src');
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) files.push(full);
  }
})(root);

function decorators(node) {
  if (!node || !ts.canHaveDecorators(node)) return [];
  return (ts.getDecorators(node) || []).map((d) => d.expression.getText());
}

const findings = [];
for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const typeOnly = new Set();
  source.forEachChild((node) => {
    if (!ts.isImportDeclaration(node)) return;
    const clause = node.importClause;
    if (!clause) return;
    const whole = Boolean(clause.isTypeOnly);
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const binding of clause.namedBindings.elements) {
        if (whole || binding.isTypeOnly) typeOnly.add(binding.name.text);
      }
    }
  });
  source.forEachChild(function visit(node) {
    if (ts.isClassDeclaration(node)) {
      const classDecorators = decorators(node);
      const injectable = classDecorators.some((d) => /^(Injectable|Controller|Resolver|Module)/.test(d));
      if (injectable) {
        for (const member of node.members) {
          if (!ts.isConstructorDeclaration(member)) continue;
          member.parameters.forEach((param, index) => {
            const typeText = param.type ? param.type.getText(source) : '<none>';
            const base = typeText.replace(/<.*$/, '').replace(/\[\]$/, '').trim();
            const paramDecorators = decorators(param);
            const hasExplicitInject = paramDecorators.some((d) => /^Inject\(/.test(d));
            if (typeOnly.has(base) && !hasExplicitInject) {
              findings.push({
                file: path.relative(root, file).replace(/\\/g, '/'),
                class: node.name ? node.name.text : '<anonymous>',
                paramIndex: index,
                param: param.name.getText(source),
                type: typeText,
              });
            }
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  });
}

const result = {
  scanned_files: files.length,
  unresolved_type_only_di_count: findings.length,
  findings,
  status: findings.length === 0 ? 'PASS' : 'FAIL',
};
console.log(JSON.stringify(result, null, 2));
if (findings.length !== 0) process.exitCode = 1;
