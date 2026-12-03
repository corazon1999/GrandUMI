// 此工具从已安装的基线运行，目标提交不能更改自己的发布资格。
const { execFileSync } = require("node:child_process");
const ts = require("typescript");

function literalData(expr) {
  if (ts.isStringLiteral(expr)) return true;
  if (ts.isArrayLiteralExpression(expr)) return expr.elements.every(literalData);
  return ts.isObjectLiteralExpression(expr) && expr.properties.every(p => ts.isPropertyAssignment(p)
    && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && literalData(p.initializer));
}

const textTags = new Set(["p", "span", "div", "strong", "em", "small", "h1", "h2", "h3", "h4", "label", "li", "td", "th", "button", "a"]);

function methodCall(node, method) {
  return ts.isCallExpression(node) && !node.questionDotToken && !node.typeArguments
    && ts.isPropertyAccessExpression(node.expression) && !node.expression.questionDotToken
    && node.expression.name.text === method;
}

function simpleArrow(node, count) {
  return ts.isArrowFunction(node) && !node.modifiers && !node.typeParameters
    && node.parameters.length === count && node.parameters.every(parameter =>
      ts.isIdentifier(parameter.name) && !parameter.dotDotDotToken && !parameter.initializer);
}

function rankShape(node, parameter) {
  node = ts.skipParentheses(node);
  if (ts.isNumericLiteral(node) && Number.isSafeInteger(Number(node.text))) return Number(node.text);
  if (!ts.isConditionalExpression(node)) return undefined;
  const condition = ts.skipParentheses(node.condition);
  let field;
  let comparison;
  if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) {
    field = ts.skipParentheses(condition.operand);
    comparison = ["!"];
  } else if (ts.isBinaryExpression(condition) && condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
      && ts.isStringLiteral(condition.right)) {
    field = ts.skipParentheses(condition.left);
    comparison = ["===", condition.right.text];
  } else {
    field = condition;
    comparison = [];
  }
  if (!ts.isPropertyAccessExpression(field) || field.questionDotToken
      || !ts.isIdentifier(field.expression) || field.expression.text !== parameter) return undefined;
  const yes = rankShape(node.whenTrue, parameter);
  const no = rankShape(node.whenFalse, parameter);
  if (yes === undefined || no === undefined) return undefined;
  return [field.name.text, comparison, yes, no];
}

// 仅比较原生列表中的直接渲染。允许可证明仅对数组副本排序的形式。
function localListSort(node) {
  if (!methodCall(node, "map") || node.arguments.length !== 1 || !simpleArrow(node.arguments[0], 1)
      || !ts.isJsxExpression(node.parent) || !ts.isJsxElement(node.parent.parent)) return undefined;
  const tag = node.parent.parent.openingElement.tagName;
  if (!ts.isIdentifier(tag) || !["ul", "ol"].includes(tag.text)) return undefined;
  const sort = node.expression.expression;
  if (!methodCall(sort, "sort") || sort.arguments.length !== 1 || !simpleArrow(sort.arguments[0], 2)) return undefined;
  const copy = sort.expression.expression;
  if (!ts.isArrayLiteralExpression(copy) || copy.elements.length !== 1) return undefined;
  const [spread] = copy.elements;
  if (!ts.isSpreadElement(spread) || !ts.isIdentifier(spread.expression)) return undefined;
  const comparator = sort.arguments[0];
  const body = ts.skipParentheses(comparator.body);
  const [left, right] = comparator.parameters.map(parameter => parameter.name.text);
  if (left === right || !ts.isBinaryExpression(body) || body.operatorToken.kind !== ts.SyntaxKind.MinusToken) return undefined;
  const leftRank = rankShape(body.left, left);
  const rightRank = rankShape(body.right, right);
  if (!Array.isArray(leftRank) || JSON.stringify(leftRank) !== JSON.stringify(rightRank)) return undefined;
  return [sort.getStart(), sort.end, spread.expression.getText()];
}

function comparable(source, name, changelog) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (file.parseDiagnostics.length) throw new Error("组件语法无法验证");
  const spans = [];
  function visit(node) {
    if (changelog) {
      if (ts.isVariableDeclaration(node) && node.name.getText(file) === "CHANGELOG" && node.initializer && literalData(node.initializer)) {
        spans.push([node.initializer.getStart(file), node.initializer.end]);
      }
    } else if (ts.isJsxText(node) && ts.isJsxElement(node.parent)
      && textTags.has(node.parent.openingElement.tagName.getText(file))) {
      spans.push([node.pos, node.end]);
    } else if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)
      && ["className", "title", "aria-label", "alt"].includes(node.name.getText(file))
      && /^[a-z][a-z0-9]*$/.test(node.parent.parent.tagName.getText(file))) {
      spans.push([node.initializer.getStart(file), node.initializer.end]);
    } else {
      const sort = localListSort(node);
      if (sort) spans.push(sort);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  let start = 0;
  let part = "";
  const parts = [];
  for (const [left, right, replacement] of spans) {
    part += source.slice(start, left);
    if (replacement === undefined) {
      parts.push(part);
      part = "";
    } else {
      part += replacement;
    }
    start = right;
  }
  parts.push(part + source.slice(start));
  return JSON.stringify(parts);
}

function inspect(repo, base, target) {
  function git(...args) {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  }
  for (const id of [base, target]) if (!/^[0-9a-f]{40}$/.test(id)) throw new Error("请使用完整提交号");
  git("merge-base", "--is-ancestor", base, target);
  const fields = git("diff", "--raw", "--no-renames", "--no-abbrev", "-z", base, target).split("\0");
  const rejected = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [oldMode, newMode, oldBlob, newBlob] = fields[i].slice(1).split(" ");
    const name = fields[i + 1];
    const ordinary = [oldMode, newMode].every(mode => ["000000", "100644"].includes(mode));
    if (ordinary && /^opcgpro-web\/tests\/[^/]+\.test\.mjs$/.test(name)) continue;
    if (ordinary && /^changelog-cache\/(?:pending|published\/[^/]+)\/[^/]+\.md$/.test(name)) continue;
    if (ordinary && /^opcgpro-web\/src\/(?:app|components)\/.+\.css$/.test(name)) {
      // Tailwind 的构建期指令和 CSS 引用同样属于依赖，必须随完整版本验证。
      const refs = id => id === "0".repeat(40) ? [] : (git("cat-file", "blob", id).match(/@(?:plugin|config|import|source|reference)\b[^;]+;|url\([^)]*\)/gi) || []);
      if (JSON.stringify(refs(oldBlob)) === JSON.stringify(refs(newBlob))) continue;
    }
    const changelog = name === "opcgpro-web/src/data/changelog.ts";
    if (oldMode === "100644" && newMode === "100644" && (changelog || /^opcgpro-web\/src\/(?:app|components)\/.+\.tsx$/.test(name))) {
      const shape = id => comparable(git("cat-file", "blob", id), name, changelog);
      if (shape(oldBlob) === shape(newBlob)) continue;
    }
    rejected.push(name);
  }
  if (rejected.length) throw new Error("需完整发布或拆分改动：\n" + rejected.join("\n"));
}

module.exports = { inspect };
if (require.main === module) {
  try { inspect(...process.argv.slice(2)); console.log("完整差异通过纯展示改动检查"); }
  catch (error) { console.error("前端热更已停止：", error.message); process.exitCode = 1; }
}
