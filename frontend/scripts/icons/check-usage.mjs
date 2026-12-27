// What the compiler can't see about icons. Names are held to the font by their type: `IconName`, made from
// icons.json, is what `<mat-icon [appIcon]>` takes, so a name that is not in the font does not compile, however it is
// built or passed. Left to check here: ways around that type, and ways of drawing an icon that don't use it.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import * as compiler from '@angular/compiler';
import ts from 'typescript';

/** Where the type and the directive live; the only code that may touch `fontIcon`. */
const ICON_DIRECTORY = 'src/app/shared/ui/icon/';
const TYPE_FILE = `${ICON_DIRECTORY}icon-name.ts`;
/** The style rules of the font itself. */
const FONT_STYLES = 'src/styles/_icons.scss';
/** Icons that Material components draw with this font on their own. Its other icons are inline SVG. */
const BUILT_IN = { '@angular/material/stepper': ['create', 'done', 'warning'] };
/** `icon`, `navIcon`, `DEFAULT_ICONS`, `iconName`, `iconFor`. */
const ICON_DECLARATION = /(icons?|iconName)$|^icon_?(for|of)/i;
/** `icon`, `appIcon`, `matDatepickerIcon`; not `svgIcon` (no font involved). */
const ICON_ATTRIBUTE = /^(?!svgIcon$)(icon|\w+Icon)$/;
const FONT_CLASS = /material[- ]symbols/i;

/**
 * @param {string} root the frontend directory
 * @param {string[]} listed the names in icons.json
 * @returns {{ problems: string[], written: Set<string> }} `written`: the listed names that appear in the app
 */
export function checkUsage(root, listed) {
  const known = new Set(listed);
  const problems = [];
  const written = new Set();
  const report = (file, what) => problems.push(`${file}: ${what}`);
  /** A literal in a place that holds an icon name. */
  const name = (file, value) => {
    if (value === '') return;
    written.add(value);
    if (!known.has(value)) report(file, `the icon "${value}" is not in the icon font`);
  };
  const context = { root: resolve(root), known, written, report, name };

  checkTypeScript(context);
  for (const file of walk(join(context.root, 'src'))) {
    const path = posix(relative(context.root, file));
    if (path.endsWith('.html')) checkTemplate(context, path, readFileSync(file, 'utf8'));
    else if (path.endsWith('.scss') && path !== FONT_STYLES && FONT_CLASS.test(readFileSync(file, 'utf8'))) {
      report(path, 'uses the icon font in a style; draw icons with <mat-icon [appIcon]>');
    }
  }
  return { problems, written: new Set([...written].filter((value) => known.has(value))) };
}

const posix = (path) => path.replaceAll('\\', '/');
const walk = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();

function checkTypeScript(context) {
  const { root, known, written, report, name } = context;
  const config = ts.readConfigFile(join(root, 'tsconfig.app.json'), ts.sys.readFile).config;
  const { options, fileNames } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const program = ts.createProgram(fileNames, { ...options, noEmit: true });
  const checker = program.getTypeChecker();

  for (const source of program.getSourceFiles()) {
    const file = posix(relative(root, source.fileName));
    if (!file.startsWith('src/') || file.startsWith('src/app/api/') || file.endsWith('.d.ts')) continue;
    if (file === TYPE_FILE) continue;
    if (/\/[/*]\s*@ts-(ignore|expect-error|nocheck)/.test(source.text)) {
      report(file, 'turns the type check off, which is what holds icon names to the font');
    }

    /** What a value of this type can be, as far as an icon name goes. */
    const judge = (type, what, depth = 0) => {
      if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.String)) {
        report(file, `"${what}" is not typed as IconName`);
      } else if (type.isUnion()) type.types.forEach((part) => judge(part, what, depth));
      // A type says what may be there, not what is: it doesn't make a name "written".
      else if (type.isStringLiteral()) {
        if (!known.has(type.value)) name(file, type.value);
      } else if (type.flags & ts.TypeFlags.TemplateLiteral) report(file, `"${what}" is a built string`);
      else if (checker.isArrayLikeType(type)) {
        for (const part of checker.getTypeArguments(type)) judge(part, what, depth + 1);
      } else if (type.getCallSignatures().length > 0) {
        // Signals and functions: what they give.
        for (const signature of type.getCallSignatures()) judge(signature.getReturnType(), what, depth + 1);
      } else if (depth === 0 && /icons$/i.test(what)) {
        for (const property of type.getProperties()) judge(checker.getTypeOfSymbol(property), what, 1);
      }
    };
    const judgeNode = (node, what) => judge(checker.getTypeAtLocation(node), what);
    const returns = (body) => {
      if (!ts.isBlock(body)) return [body];
      const found = [];
      const visit = (node) => {
        if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
        else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
      };
      ts.forEachChild(body, visit);
      return found;
    };

    const declaration = (node) => {
      const what = node.name && (node.name.text ?? node.name.getText());
      if (!what || !ICON_DECLARATION.test(what.replace(/^#/, ''))) return;
      if (ts.isPropertyAssignment(node)) judgeNode(node.initializer, what);
      else if (ts.isShorthandPropertyAssignment(node)) judgeNode(node.name, what);
      else if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) {
        if (node.body) returns(node.body).forEach((value) => judgeNode(value, what));
      } else if (
        ts.isVariableDeclaration(node) ||
        ts.isPropertyDeclaration(node) ||
        ts.isPropertySignature(node) ||
        ts.isParameter(node)
      ) {
        judgeNode(node.name, what);
        // The declared type may be right while what is put in was widened.
        if (node.initializer && ts.isStringLiteralLike(node.initializer)) judgeNode(node.initializer, what);
      }
    };

    const visit = (node) => {
      declaration(node);
      if (ts.isImportDeclaration(node)) {
        for (const icon of BUILT_IN[node.moduleSpecifier.text] ?? []) name(file, icon);
        return;
      }
      if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isTypePredicateNode(node)) {
        if (node.type && /\bIconName\b/.test(node.type.getText())) report(file, `casts to IconName: ${node.getText()}`);
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        ICON_DECLARATION.test(node.left.name.text.replace(/^#/, ''))
      ) {
        if (node.left.name.text !== 'fontIcon') judgeNode(node.right, node.left.name.text);
      }
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'fontIcon' && !file.startsWith(ICON_DIRECTORY)) {
        report(file, 'sets fontIcon, which takes any string; bind [appIcon] instead');
      }
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
        if (FONT_CLASS.test(node.text) && !node.parent.getText().includes('setDefaultFontSetClass')) {
          report(file, 'uses the icon font by its class; draw icons with <mat-icon [appIcon]>');
        }
        if (known.has(node.text) && isValue(node)) written.add(node.text);
      }
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'template' && inComponent(node)) {
        if (ts.isStringLiteralLike(node.initializer)) checkTemplate(context, file, node.initializer.text);
        else report(file, 'the template is not a plain string, so its icons cannot be checked');
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

const inComponent = (node) =>
  ts.isCallExpression(node.parent.parent) && node.parent.parent.expression.getText() === 'Component';

/** Not a type, a key or a comparison: those don't put an icon anywhere. */
function isValue(node) {
  const { parent } = node;
  if (ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent) || parent.name === node) return false;
  return !(ts.isBinaryExpression(parent) && /^[!=]==?$/.test(parent.operatorToken.getText()));
}

function checkTemplate(context, file, template) {
  const { report, name, known, written } = context;
  const parsed = compiler.parseTemplate(template, file);
  for (const error of parsed.errors ?? []) report(file, error.msg);

  /** The literals an expression can give. */
  const literals = (node) => {
    if (node instanceof compiler.ASTWithSource) literals(node.ast);
    else if (node instanceof compiler.LiteralPrimitive) {
      if (typeof node.value === 'string') name(file, node.value);
    } else if (node instanceof compiler.Conditional) {
      literals(node.trueExp);
      literals(node.falseExp);
    } else if (node instanceof compiler.Binary && ['||', '??'].includes(node.operation)) {
      literals(node.left);
      literals(node.right);
    } else if (node instanceof compiler.ParenthesizedExpression || node instanceof compiler.NonNullAssert) {
      literals(node.expression);
    } else if (node instanceof compiler.LiteralArray) node.expressions.forEach(literals);
  };

  const binding = (input) => {
    const source = input.valueSpan?.toString() ?? '';
    if (input.name === 'fontIcon') report(file, 'binds fontIcon, which takes any string; bind [appIcon] instead');
    else if (FONT_CLASS.test(input.name) || FONT_CLASS.test(source)) {
      report(file, 'uses the icon font by its class; draw icons with <mat-icon [appIcon]>');
    }
    if (ICON_ATTRIBUTE.test(input.name)) literals(input.value);
    if (ICON_ATTRIBUTE.test(input.name) || /\bicons?\s*:/i.test(source)) {
      if (source.includes('$any(')) report(file, '$any() takes the type off an icon name');
    }
    // `[status]="{ icon: 'x' }"`
    const ast = input.value instanceof compiler.ASTWithSource ? input.value.ast : input.value;
    if (ast instanceof compiler.LiteralMap) {
      ast.keys.forEach((key, i) => ICON_ATTRIBUTE.test(key.key ?? '') && literals(ast.values[i]));
    }
  };

  class Visitor extends compiler.TmplAstRecursiveVisitor {
    visitElement(element) {
      for (const { name: attribute, value } of element.attributes) {
        if (attribute === 'fontIcon') report(file, 'sets fontIcon, which takes any string; bind [appIcon] instead');
        else if (attribute === 'appIcon')
          report(file, `write [appIcon]="'${value}'": only a binding is always checked`);
        else if (attribute === 'class' && FONT_CLASS.test(value)) {
          report(file, 'uses the icon font by its class; draw icons with <mat-icon [appIcon]>');
        } else if (ICON_ATTRIBUTE.test(attribute)) name(file, value);
      }
      element.inputs.forEach(binding);
      if (element.name === 'mat-icon') {
        if (element.children.some((child) => !(child instanceof compiler.TmplAstText) || child.value.trim())) {
          report(file, 'writes an icon as the content of <mat-icon>; bind [appIcon] instead');
        }
        const named = [...element.inputs, ...element.attributes].some((a) => /^(appIcon|svgIcon)$/.test(a.name));
        if (!named) report(file, '<mat-icon> without [appIcon] or svgIcon');
      }
      super.visitElement(element);
    }

    visitTemplate(node) {
      node.inputs.forEach(binding);
      super.visitTemplate(node);
    }

    visitLetDeclaration(node) {
      if (ICON_DECLARATION.test(node.name)) literals(node.value);
    }
  }
  compiler.tmplAstVisitAll(new Visitor(), parsed.nodes);

  // The compiler has judged the names; whether one is used is told by its standing anywhere in the template:
  // `iconFor('home')`, `@let glyph = 'home'`, `@for (i of ['home']; ...)`, `{ a: 'home' }[k]`.
  class Written extends compiler.CombinedRecursiveAstVisitor {
    visitLiteralPrimitive(literal) {
      if (known.has(literal.value)) written.add(literal.value);
    }

    visitBinary(node) {
      // A comparison draws nothing.
      const sides = [node.left, node.right];
      const drawn = /^[!=]==?$/.test(node.operation)
        ? sides.filter((s) => !(s instanceof compiler.LiteralPrimitive))
        : sides;
      drawn.forEach((side) => this.visit(side));
    }
  }
  compiler.tmplAstVisitAll(new Written(), parsed.nodes);
}
