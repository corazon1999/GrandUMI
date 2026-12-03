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
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  let start = 0;
  const parts = [];
  for (const [left, right] of spans) {
    parts.push(source.slice(start, left));
    start = right;
  }
  parts.push(source.slice(start));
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
