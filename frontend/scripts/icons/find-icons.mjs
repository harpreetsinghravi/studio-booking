// Finds every Material Symbols name the app can render. The rule that makes this possible: an icon name is written
// either in a template (an `icon`/`...Icon` attribute or the text of <mat-icon>) or in a declaration whose name
// contains "icon". Anything this cannot follow is reported as a problem rather than guessed at.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as compiler from '@angular/compiler';
import ts from 'typescript';

const NAME = /^[a-z0-9_]+$/;
const ICON_DECLARATION = /icon/i;
/** `icon`, `fontIcon`, `matDatepickerIcon`; not `svgIcon` (no font involved). */
const ICON_ATTRIBUTE = /^(?!svgIcon$)(icon|\w+Icon)$/;
/** Calls whose arguments hold the value. */
const WRAPPERS = new Set(['signal', 'computed', 'linkedSignal', 'input', 'model']);
/** Icons that Material components draw with this font on their own. Its other icons are inline SVG. */
const BUILT_IN = { '@angular/material/stepper': ['create', 'done', 'warning'] };

/**
 * @param {Record<string, string>} sources path -> content of the app's .ts and .html files (no tests)
 * @returns {{ icons: Map<string, string>, problems: string[] }} name -> first file that uses it
 */
export function findIcons(sources) {
  const icons = new Map();
  const problems = [];
  for (const [file, content] of Object.entries(sources)) {
    const found = (name) => {
      if (!NAME.test(name)) problems.push(`${file}: "${name}" is not an icon name`);
      else if (!icons.has(name)) icons.set(name, file);
    };
    const unclear = (what) =>
      problems.push(`${file}: can't tell which icon "${what}" is; use a literal or a declaration named *icon*`);
    if (file.endsWith('.html')) scanTemplate(content, file, found, unclear, problems);
    else scanTypeScript(content, file, found, unclear, problems);
  }
  return { icons, problems };
}

/** The .ts and .html files under `directory`, without tests and the generated API client. */
export function readSources(directory) {
  const entries = readdirSync(directory, { recursive: true, withFileTypes: true });
  return Object.fromEntries(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => /\.(ts|html)$/.test(path) && !/\.spec\.ts$|[\\/]app[\\/]api[\\/]/.test(path))
      .sort()
      .map((path) => [relative(directory, path).replaceAll('\\', '/'), readFileSync(path, 'utf8')]),
  );
}

function scanTemplate(template, file, found, unclear, problems) {
  const parsed = compiler.parseTemplate(template, file);
  for (const error of parsed.errors ?? []) problems.push(`${file}: ${error.msg}`);

  const evaluate = (node) => {
    if (node instanceof compiler.ASTWithSource) return evaluate(node.ast);
    if (node instanceof compiler.LiteralPrimitive) {
      if (typeof node.value === 'string' && node.value !== '') found(node.value);
    } else if (node instanceof compiler.Conditional) {
      evaluate(node.trueExp);
      evaluate(node.falseExp);
    } else if (node instanceof compiler.Binary && ['||', '??'].includes(node.operation)) {
      evaluate(node.left);
      evaluate(node.right);
    } else if (node instanceof compiler.ParenthesizedExpression) evaluate(node.expression);
    else if (node instanceof compiler.NonNullAssert) evaluate(node.expression);
    else if (node instanceof compiler.Call || node instanceof compiler.SafeCall) follow(node.receiver);
    else follow(node);
  };
  // A value made elsewhere: fine if its name says "icon", because the TypeScript scan then reads what it holds.
  const follow = (node) => {
    if (node instanceof compiler.KeyedRead) follow(node.receiver);
    else if (!ICON_DECLARATION.test(node?.name ?? '')) unclear(node?.name ?? 'an expression');
  };

  class Visitor extends compiler.TmplAstRecursiveVisitor {
    #inIcon = false;

    visitElement(element) {
      for (const { name, value } of element.attributes) if (ICON_ATTRIBUTE.test(name) && value) found(value);
      for (const input of element.inputs) if (ICON_ATTRIBUTE.test(input.name)) evaluate(input.value);
      const outer = this.#inIcon;
      this.#inIcon =
        element.name === 'mat-icon' ||
        element.attributes.some((a) => a.name === 'class' && a.value.includes('material-symbols'));
      super.visitElement(element);
      this.#inIcon = outer;
    }

    visitTemplate(node) {
      // `*directive` hosts: the element inside is visited by the base class.
      for (const input of node.inputs) if (ICON_ATTRIBUTE.test(input.name)) evaluate(input.value);
      super.visitTemplate(node);
    }

    visitText(text) {
      if (this.#inIcon && text.value.trim()) found(text.value.trim());
    }

    visitBoundText(text) {
      if (!this.#inIcon) return;
      const { ast } = text.value;
      for (const literal of ast.strings ?? []) if (literal.trim()) found(literal.trim());
      for (const expression of ast.expressions ?? []) evaluate(expression);
    }
  }
  compiler.tmplAstVisitAll(new Visitor(), parsed.nodes);
}

function scanTypeScript(code, file, found, unclear, problems) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const nameOf = (node) => node?.name?.text ?? node?.text ?? '';

  const evaluate = (node) => {
    if (!node) return;
    if (ts.isStringLiteralLike(node)) {
      if (node.text !== '') found(node.text);
    } else if (ts.isConditionalExpression(node)) {
      evaluate(node.whenTrue);
      evaluate(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      evaluate(node.left);
      evaluate(node.right);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      evaluate(node.expression);
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) evaluate(property.initializer);
        else evaluate(property.name ?? property.expression);
      }
    } else if (ts.isArrayLiteralExpression(node)) node.elements.forEach(evaluate);
    else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) returned(node.body).forEach(evaluate);
    else if (ts.isCallExpression(node)) {
      // `input.required()`, `computed(...)`
      const callee = node.expression;
      const wrapper = ts.isPropertyAccessExpression(callee) && nameOf(callee) === 'required' ? callee : null;
      if (WRAPPERS.has(nameOf(wrapper?.expression ?? callee))) node.arguments.forEach(evaluate);
      else if (nameOf(callee) !== 'inject' && !ICON_DECLARATION.test(nameOf(callee))) unclear(node.getText());
    } else if (ts.isElementAccessExpression(node)) evaluate(node.expression);
    else if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      if (node.getText() !== 'undefined' && !ICON_DECLARATION.test(nameOf(node))) unclear(node.getText());
    } else if (ts.isTemplateExpression(node)) unclear(node.getText());
    // Numbers, booleans, null: no icon.
  };
  const returned = (body) => {
    if (!ts.isBlock(body)) return [body];
    const values = [];
    const walk = (node) => {
      if (ts.isReturnStatement(node)) values.push(node.expression);
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, walk);
    };
    ts.forEachChild(body, walk);
    return values;
  };

  const visit = (node) => {
    const named = ICON_DECLARATION.test(nameOf(node));
    if (ts.isImportDeclaration(node)) {
      (BUILT_IN[node.moduleSpecifier.text] ?? []).forEach(found);
      return;
    }
    if (ts.isPropertyAssignment(node) && nameOf(node) === 'template') {
      if (ts.isStringLiteralLike(node.initializer)) {
        scanTemplate(node.initializer.text, file, found, unclear, problems);
      }
    } else if (
      (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
      named
    ) {
      evaluate(node.initializer);
    } else if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && named && node.body) {
      returned(node.body).forEach(evaluate);
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (ICON_DECLARATION.test(nameOf(node.left))) evaluate(node.right);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: target, name } = node.expression;
      if (name.text === 'set' && ICON_DECLARATION.test(nameOf(target))) node.arguments.forEach(evaluate);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
