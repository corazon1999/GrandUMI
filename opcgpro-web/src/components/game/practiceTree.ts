import type { PracticeNode, PracticeSnapshot } from "@/types/net";

type Tree = NonNullable<PracticeSnapshot["tree"]>;

export interface PracticeRow {
  node: PracticeNode;
  level: number;
  onRoute: boolean;
  fork: boolean;
  leaf: boolean;
}

/** 仅在分叉处缩进，长对局的直线路段仍可在同一列阅读。 */
export function practiceRows(tree: Tree) {
  if (tree.version !== 1) return [];
  const children = new Map<number | null, PracticeNode[]>();
  const byId = new Map<number, PracticeNode>();
  for (const node of tree.nodes) {
    if (byId.has(node.id) || (node.parent !== null && !byId.has(node.parent))) return [];
    byId.set(node.id, node);
    const group = children.get(node.parent) ?? [];
    group.push(node);
    children.set(node.parent, group);
  }
  const root = children.get(null);
  if (root?.length !== 1 || !byId.has(tree.current)) return [];
  const route = new Set<number>();
  for (let id: number | null = tree.current; id !== null; id = byId.get(id)!.parent) route.add(id);
  const rows: PracticeRow[] = [];
  function visit(node: PracticeNode, level: number, fork: boolean) {
    const group = children.get(node.id) ?? [];
    rows.push({ node, level, fork, onRoute: route.has(node.id), leaf: group.length === 0 });
    for (const child of group) visit(child, level + (group.length > 1 ? 1 : 0), group.length > 1);
  }
  visit(root[0], 0, false);
  return rows;
}
