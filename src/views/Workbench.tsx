import { FolderPlus, LayoutGrid, Maximize, Minus, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { toast } from "sonner";
import { Button, Input, Menu, Popover } from "@/components/ui";
import { hasKey, sortIntoTree } from "@/lib/ai";
import { dayKey } from "@/lib/dates";
import { useNav } from "@/lib/nav";
import { isInside, nodePath, nodes, PATH_SEP, placements, setTopicNode, setTopicOffset, tasks, topics, workbenchData, type Task, type Topic, type TreeNode } from "@/lib/repo";
import { useSettings } from "@/lib/settings";
import { useLocal, useQuery } from "@/lib/store";
import { cn } from "@/lib/utils";
import { StrandView } from "./StrandView";

/* Workbench: Leanders Arbeit als Baum auf einer unendlichen Fläche.
 * Oben seine Stränge, darunter Äste, unten die Themen. Kästchen bekommen beim Drüberfahren
 * unten eine runde Lasche mit Plus: klicken klappt auf, ziehen verbindet. */

const ROOT_H = 30;
const NODE_H = 50;
const STRAND_H = 56;
const GAP_Y = 64;
const GAP_X = 26;
const LEAF_H = 30;
const LEAF_GAP = 7;
const LEAF_INDENT = 22;

type Box = { x: number; y: number; w: number; h: number };
interface NodeItem extends Box {
  kind: "node";
  id: number; // 0 = "Meine Arbeit"
  name: string;
  sub: string;
  level: number;
  collapsed: boolean;
  hasKids: boolean;
  overdue: boolean;
  color: string | null; // eigene oder geerbte Farbe
  ownColor: boolean;
}
interface LeafItem extends Box {
  kind: "leaf";
  topic: Topic;
  open: number;
  overdue: boolean;
}
interface Edge {
  d: string;
  color: string | null;
}

/** Farben für die Umrandung von Strängen und Ästen */
export const NODE_COLORS: { c: string; name: string }[] = [
  { c: "#d97757", name: "Terrakotta" },
  { c: "#d4a95a", name: "Sand" },
  { c: "#93ad6c", name: "Oliv" },
  { c: "#5fa8a3", name: "Petrol" },
  { c: "#6f98d0", name: "Blau" },
  { c: "#a08ad0", name: "Lavendel" },
  { c: "#cf7d98", name: "Rosé" },
];

let measureCtx: CanvasRenderingContext2D | null = null;
function textW(t: string, font: string) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx!.font = font;
  return measureCtx!.measureText(t).width;
}
const F_NODE = "500 14px 'Inter Variable', Inter, sans-serif";
const F_SUB = "400 11.5px 'Inter Variable', Inter, sans-serif";
const F_STRAND = "600 17px 'Source Serif 4 Variable', Georgia, serif";

function blobPath(w: number, h: number, t: number) {
  const r = 12;
  const cx = w / 2;
  const W = Math.min(46, w / 2 - r);
  const D = 13 * t;
  const cy = h / 2;
  const RW = Math.min(20, h / 2 - r + 2);
  const RD = 15 * t;
  const right = `V${cy - RW} C${w} ${cy - RW * 0.5} ${w + RD} ${cy - RW * 0.55} ${w + RD} ${cy} C${w + RD} ${cy + RW * 0.55} ${w} ${cy + RW * 0.5} ${w} ${cy + RW}`;
  return `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} ${right} V${h - r} Q${w} ${h} ${w - r} ${h} H${cx + W} C${cx + W * 0.5} ${h} ${cx + W * 0.55} ${h + D} ${cx} ${h + D} C${cx - W * 0.55} ${h + D} ${cx - W * 0.5} ${h} ${cx - W} ${h} H${r} Q0 ${h} 0 ${h - r} V${r} Q0 0 ${r} 0 Z`;
}

/** Verbindung von einem Kasten (Mitte unten) zu einem Kind (Mitte oben): weich geschwungen */
function conn(x1: number, y1: number, x2: number, y2: number) {
  const k = Math.max(28, Math.abs(y2 - y1) * 0.55);
  return `M${x1} ${y1} C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2}`;
}

/** Verbindung von einem Kasten zu einem Thema: geschwungen nach unten zur Kante links, dann weich hinein */
function leafConn(x1: number, y1: number, lx: number, ly: number) {
  const sx = lx - 12;
  const ey = Math.max(y1 + 8, ly - 12);
  const k = (ey - y1) * 0.5;
  return `M${x1} ${y1} C${x1} ${y1 + k} ${sx} ${ey - k} ${sx} ${ey} Q${sx} ${ly} ${sx + 12} ${ly} H${lx}`;
}

export type Preview = { kind: "node" | "topic"; ids: number[]; dx: number; dy: number } | null;

function layout(all: TreeNode[], tops: Topic[], open: Task[], pv: Preview) {
  const today = dayKey();
  const kids = new Map<number, TreeNode[]>();
  for (const n of all) {
    const p = n.parent_id ?? 0;
    kids.set(p, [...(kids.get(p) ?? []), n]);
  }
  const ids = new Set(all.map((n) => n.id));
  const topicsAt = new Map<number, Topic[]>();
  for (const t of tops) if (t.node_id && ids.has(t.node_id)) topicsAt.set(t.node_id, [...(topicsAt.get(t.node_id) ?? []), t]);
  const openOf = new Map<number, Task[]>();
  for (const k of open) if (k.topic_id) openOf.set(k.topic_id, [...(openOf.get(k.topic_id) ?? []), k]);

  // Summen im Teilbaum
  const sum = new Map<number, { open: number; overdue: boolean; topics: number }>();
  const calc = (id: number): { open: number; overdue: boolean; topics: number } => {
    let o = 0;
    let od = false;
    let tc = 0;
    for (const t of topicsAt.get(id) ?? []) {
      const ks = openOf.get(t.id) ?? [];
      o += ks.length;
      tc++;
      if (ks.some((k) => k.due && k.due < today)) od = true;
    }
    for (const c of kids.get(id) ?? []) {
      const r = calc(c.id);
      o += r.open;
      tc += r.topics;
      od = od || r.overdue;
    }
    const r = { open: o, overdue: od, topics: tc };
    sum.set(id, r);
    return r;
  };
  calc(0);

  type T = { node: TreeNode | null; w: number; h: number; level: number; children: (T | { leaves: Topic[]; w: number; h: number })[]; sw: number };
  const leafW = (t: Topic) => Math.ceil(textW(t.name, F_NODE) + 24 + (openOf.get(t.id)?.length ? 18 : 0) + 10);
  const build = (n: TreeNode | null, level: number): T => {
    const id = n?.id ?? 0;
    const s = sum.get(id)!;
    const strand = level === 1;
    const ch = kids.get(id) ?? [];
    const leaves = topicsAt.get(id) ?? [];
    const collapsed = !!n?.collapsed && (ch.length > 0 || leaves.length > 0);
    const sub = subText(n, ch.length, leaves.length, s, collapsed);
    const w = n ? Math.ceil(Math.max(textW(n.name, strand ? F_STRAND : F_NODE), textW(sub, F_SUB)) + 34) : Math.ceil(textW("Meine Arbeit", F_STRAND) + 10);
    const h = n ? (strand ? STRAND_H : NODE_H) : ROOT_H;
    const children: T["children"] = [];
    if (!collapsed) {
      if (leaves.length) {
        const lw = Math.max(...leaves.map(leafW)) + LEAF_INDENT;
        children.push({ leaves, w: lw, h: leaves.length * (LEAF_H + LEAF_GAP) });
      }
      for (const c of ch) children.push(build(c, level + 1));
    }
    const cw = children.reduce((a, c) => a + ("sw" in c ? c.sw : c.w), 0) + GAP_X * Math.max(0, children.length - 1);
    return { node: n, w, h, level, children, sw: Math.max(w, cw) };
  };
  const root = build(null, 0);

  const levelH = (l: number) => (l === 0 ? ROOT_H : l === 1 ? STRAND_H : NODE_H);
  const levelY: number[] = [0];
  for (let l = 1; l < 12; l++) levelY[l] = levelY[l - 1] + levelH(l - 1) + GAP_Y;

  const items: (NodeItem | LeafItem)[] = [];
  const edges: Edge[] = [];
  const place = (t: T, left: number, ox: number, oy: number, parent: NodeItem | null) => {
    const id = t.node?.id ?? 0;
    const color = t.node?.color || parent?.color || null;
    // eigener Versatz (frei verschoben) plus der von oben geerbte
    let dx = ox + (t.node?.dx ?? 0);
    let dy = oy + (t.node?.dy ?? 0);
    if (pv?.kind === "node" && pv.ids.includes(id)) {
      dx += pv.dx;
      dy += pv.dy;
    }
    const cx = left + t.sw / 2;
    const y = levelY[t.level];
    const s = sum.get(id)!;
    const ch = kids.get(id) ?? [];
    const lv = topicsAt.get(id) ?? [];
    const collapsed = !!t.node?.collapsed && (ch.length > 0 || lv.length > 0);
    const me: NodeItem = {
      kind: "node",
      id,
      name: t.node?.name ?? "Meine Arbeit",
      sub: subText(t.node, ch.length, lv.length, s, collapsed),
      level: t.level,
      x: cx - t.w / 2 + dx,
      y: y + dy,
      w: t.w,
      h: t.h,
      collapsed,
      hasKids: ch.length > 0 || lv.length > 0,
      overdue: s.overdue,
      color,
      ownColor: !!t.node?.color,
    };
    items.push(me);
    if (parent) edges.push({ d: conn(parent.x + parent.w / 2, parent.y + parent.h, me.x + me.w / 2, me.y), color });
    const cw = t.children.reduce((a, c) => a + ("sw" in c ? c.sw : c.w), 0) + GAP_X * Math.max(0, t.children.length - 1);
    let x = cx - cw / 2;
    const cy = levelY[t.level + 1];
    for (const c of t.children) {
      if ("sw" in c) {
        place(c, x, dx, dy, me);
        x += c.sw + GAP_X;
      } else {
        c.leaves.forEach((tp, i) => {
          let lx = x + LEAF_INDENT + dx + (tp.wb_dx ?? 0);
          let ly = cy + i * (LEAF_H + LEAF_GAP) + dy + (tp.wb_dy ?? 0);
          if (pv?.kind === "topic" && pv.ids.includes(tp.id)) {
            lx += pv.dx;
            ly += pv.dy;
          }
          edges.push({ d: leafConn(me.x + me.w / 2, me.y + me.h, lx, ly + LEAF_H / 2), color });
          const ks = openOf.get(tp.id) ?? [];
          items.push({ kind: "leaf", topic: tp, open: ks.length, overdue: ks.some((k) => k.due && k.due < today), x: lx, y: ly, w: c.w - LEAF_INDENT, h: LEAF_H });
        });
        x += c.w + GAP_X;
      }
    }
  };
  place(root, 0, 0, 0, null);
  return { items, edges };
}

function subText(n: TreeNode | null, nKids: number, nLeaves: number, s: { open: number; topics: number }, collapsed: boolean) {
  if (!n) return "";
  if (collapsed) {
    if (nKids) return `▸ ${nKids} ${nKids === 1 ? "Ast" : "Äste"}`;
    return `▸ ${nLeaves} ${nLeaves === 1 ? "Thema" : "Themen"}`;
  }
  if (!s.topics) return "leer";
  return s.open ? `${s.open} offen` : `${s.topics} ${s.topics === 1 ? "Thema" : "Themen"}`;
}

type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "link"; from: number; sx: number; sy: number; moved: boolean }
  | { kind: "topic"; topic: Topic; sx: number; sy: number; moved: boolean; inTree: boolean; mod: boolean }
  | { kind: "lasso"; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: "node"; id: number; sx: number; sy: number; moved: boolean };

export function Workbench() {
  const nav = useNav();
  const { s } = useSettings();
  const { data } = useQuery(() => workbenchData(), []);
  const [view, setView] = useLocal("wb-view", { x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pt, setPt] = useState<{ x: number; y: number } | null>(null); // Mauszeiger in Weltkoordinaten
  const [target, setTarget] = useState<{ kind: "node" | "root"; id: number } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [newStrand, setNewStrand] = useState("");
  const [focus, setFocus] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);

  const all = data?.nodes ?? [];
  const strands = all.filter((n) => n.parent_id == null);
  const unplaced = (data?.topics ?? []).filter((t) => !t.node_id || !all.some((n) => n.id === t.node_id));
  const [pv, setPv] = useState<Preview>(null);
  // Nach dem Loslassen bleibt die Vorschau stehen, bis die gespeicherten Daten da sind (sonst springt es kurz zurück)
  const clearPv = useRef(false);
  useEffect(() => {
    if (clearPv.current) {
      clearPv.current = false;
      setPv(null);
    }
  }, [data]);
  // Mehrere Themen ausgewählt (Strg/Umschalt + Klick oder Rahmen mit Umschalt + Ziehen)
  const [picked, setPicked] = useState<Set<number>>(new Set());
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && picked.size && setPicked(new Set());
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [picked]);
  const { items, edges } = useMemo(() => (data ? layout(data.nodes, data.topics, data.open, pv) : { items: [], edges: [] }), [data, pv]);

  const toWorld = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };

  function fit() {
    if (!box.current || !items.length) return;
    const r = box.current.getBoundingClientRect();
    const minX = Math.min(...items.map((i) => i.x)) - 40;
    const maxX = Math.max(...items.map((i) => i.x + i.w)) + 40;
    const minY = Math.min(...items.map((i) => i.y)) - 40;
    const maxY = Math.max(...items.map((i) => i.y + i.h)) + 60;
    const k = Math.min(1.2, Math.max(0.3, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
    setView({ k, x: (r.width - (maxX - minX) * k) / 2 - minX * k, y: Math.max(20, (r.height - (maxY - minY) * k) / 2) - minY * k });
  }
  useEffect(() => {
    if (!fitted.current && items.length > 1 && view.x === 0 && view.y === 0) {
      fitted.current = true;
      fit();
    }
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function zoomAt(cx: number, cy: number, factor: number) {
    const r = box.current!.getBoundingClientRect();
    const k = Math.min(2.5, Math.max(0.25, view.k * factor));
    const px = cx - r.left;
    const py = cy - r.top;
    setView({ k, x: px - ((px - view.x) / view.k) * k, y: py - ((py - view.y) / view.k) * k });
  }
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = (e: WheelEvent) => {
      if (focus) return; // in der Strang-Ansicht scrollt das Mausrad normal
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  });

  /* ---------- Aktionen ---------- */

  async function moveTopic(t: Topic, nodeId: number | null) {
    if (t.node_id === nodeId) return;
    const from = t.node_id ? nodePath(t.node_id, all).join(PATH_SEP) : null;
    await setTopicNode(t.id, nodeId);
    if (nodeId) {
      const to = nodePath(nodeId, all).join(PATH_SEP);
      await placements.add(t.name, from, to);
      toast("Gemerkt", {
        description: `„${t.name}“ gehört für dich zu ${to}. So etwas sortiere ich ab jetzt gleich dahin.`,
        action: {
          label: "Rückgängig",
          onClick: async () => {
            await setTopicNode(t.id, t.node_id ?? null);
            await placements.removeLast();
          },
        },
      });
    }
  }
  /** Mehrere Themen auf einmal unter einen Ast hängen */
  async function moveTopics(list: Topic[], nodeId: number) {
    const todo = list.filter((t) => t.node_id !== nodeId);
    if (!todo.length) return;
    if (todo.length === 1) return moveTopic(todo[0], nodeId);
    const to = nodePath(nodeId, all).join(PATH_SEP);
    const before = todo.map((t) => ({ id: t.id, node_id: t.node_id ?? null }));
    for (const t of todo) {
      await setTopicNode(t.id, nodeId);
      await placements.add(t.name, t.node_id ? nodePath(t.node_id, all).join(PATH_SEP) : null, to);
    }
    setPicked(new Set());
    toast(`${todo.length} Themen hängen jetzt unter ${to}`, {
      description: "Gemerkt, so sortiere ich Ähnliches künftig gleich dahin.",
      action: {
        label: "Rückgängig",
        onClick: async () => {
          for (const b of before) await setTopicNode(b.id, b.node_id);
        },
      },
    });
  }
  /** Neuen Ast anlegen und die ausgewählten Themen hineinhängen */
  async function groupPicked() {
    const list = (data?.topics ?? []).filter((t) => picked.has(t.id));
    if (!list.length) return;
    // gemeinsamer Ast der Auswahl (sonst der des ersten Themas)
    const parents = [...new Set(list.map((t) => t.node_id ?? null))];
    const parent = parents.length === 1 ? parents[0] : (list[0].node_id ?? null);
    if (!parent) {
      toast("Erst einsortieren", { description: "Die Themen brauchen schon einen Platz im Baum." });
      return;
    }
    const id = await nodes.create("Neuer Ast", parent);
    await nodes.setCollapsed(parent, false);
    for (const t of list) await setTopicNode(t.id, id);
    setPicked(new Set());
    setEditing(id);
  }
  async function moveNode(id: number, parent: number | null) {
    const n = all.find((x) => x.id === id);
    if (!n || n.parent_id === parent) return;
    if (parent && isInside(parent, id, all)) {
      toast("Das geht nicht", { description: "Ein Ast kann nicht unter sich selbst hängen." });
      return;
    }
    const before = n.parent_id;
    await nodes.move(id, parent);
    toast(parent ? `„${n.name}“ hängt jetzt unter ${nodePath(parent, all).join(PATH_SEP)}` : `„${n.name}“ ist jetzt ein Strang`, {
      action: { label: "Rückgängig", onClick: () => nodes.move(id, before) },
    });
  }
  const [adder, setAdder] = useState<{ id: number; mode: "aufgabe" | "ast" } | null>(null);
  async function addChild(parent: number | null) {
    const id = await nodes.create(parent ? "Neuer Ast" : "Neuer Strang", parent);
    if (parent) await nodes.setCollapsed(parent, false);
    setEditing(id);
  }
  async function removeNode(n: TreeNode) {
    await nodes.remove(n.id);
    toast(`„${n.name}“ gelöscht`, { description: "Was darunter hing, ist eine Ebene nach oben gerutscht." });
  }
  async function addStrand(name: string) {
    if (!name.trim() || strands.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())) return;
    await nodes.create(name, null);
    setNewStrand("");
  }
  async function sortAll() {
    if (!(await hasKey())) {
      toast.error("Dafür braucht Mortel deinen Claude-Schlüssel", { description: "Einstellungen → KI" });
      return;
    }
    setBusy(true);
    try {
      const r = await sortIntoTree(s, false);
      toast(r.placed ? `${r.placed} Themen einsortiert` : "Nichts zu tun", {
        description: r.placed ? "Häng um, was nicht passt. Mortel lernt daraus." : "Alle Themen haben schon einen Platz.",
        action: r.placed
          ? {
              label: "Rückgängig",
              onClick: async () => {
                for (const b of r.before) await setTopicNode(b.id, b.node_id);
              },
            }
          : undefined,
      });
    } catch (e) {
      toast.error("Hat nicht geklappt", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  /* ---------- Ziehen ---------- */

  /** Kasten unter dem Mauszeiger, ohne den gerade gezogenen (und was daran hängt) */
  const findTarget = (cx: number, cy: number, skipNode?: number) => {
    for (const raw of document.elementsFromPoint(cx, cy)) {
      const el = (raw as HTMLElement).closest("[data-node]") as HTMLElement | null;
      if (!el) continue;
      const id = Number(el.dataset.node);
      if (skipNode && id && isInside(id, skipNode, all)) continue;
      return id === 0 ? { kind: "root" as const, id: 0 } : { kind: "node" as const, id };
    }
    return null;
  };
  const skipOf = (d: Drag) => (d.kind === "node" ? d.id : undefined);

  useEffect(() => {
    if (!drag) return;
    const mv = (e: PointerEvent) => {
      if (drag.kind === "lasso") {
        const w = toWorld(e.clientX, e.clientY);
        setDrag({ ...drag, x1: w.x, y1: w.y });
        return;
      }
      if (drag.kind === "pan") {
        setView((v) => ({ ...v, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy }));
        return;
      }
      const moved = drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5;
      if (moved !== drag.moved) setDrag({ ...drag, moved } as Drag);
      if (moved) {
        setPt(toWorld(e.clientX, e.clientY));
        const tg = findTarget(e.clientX, e.clientY, skipOf(drag));
        // beim freien Verschieben eines Themas zählt nur ein anderer Ast als Ziel
        setTarget(drag.kind === "topic" && drag.inTree && tg?.kind === "node" && tg.id === drag.topic.node_id ? null : tg);
        if (drag.kind === "node" || (drag.kind === "topic" && drag.inTree))
          setPv({
            kind: drag.kind,
            ids: drag.kind === "node" ? [drag.id] : groupOf(drag.topic).map((t) => t.id),
            dx: (e.clientX - drag.sx) / view.k,
            dy: (e.clientY - drag.sy) / view.k,
          });
      }
    };
    const up = async (e: PointerEvent) => {
      const d = drag;
      if (d.kind === "lasso") {
        setDrag(null);
        const [ax, bx] = [Math.min(d.x0, d.x1), Math.max(d.x0, d.x1)];
        const [ay, by] = [Math.min(d.y0, d.y1), Math.max(d.y0, d.y1)];
        const hit = items.filter((i): i is LeafItem => i.kind === "leaf" && i.x < bx && i.x + i.w > ax && i.y < by && i.y + i.h > ay).map((i) => i.topic.id);
        const n = new Set(d.add ? picked : []);
        hit.forEach((h) => n.add(h));
        setPicked(n);
        return;
      }
      const tg = d.kind !== "pan" && d.moved ? findTarget(e.clientX, e.clientY, skipOf(d)) : null;
      const ddx = d.kind !== "pan" ? (e.clientX - d.sx) / view.k : 0;
      const ddy = d.kind !== "pan" ? (e.clientY - d.sy) / view.k : 0;
      setDrag(null);
      setPt(null);
      setTarget(null);
      if (d.kind === "pan") return;
      if (!d.moved) {
        setPv(null);
        // Klick
        if (d.kind === "link") {
          const n = all.find((x) => x.id === d.from);
          const it = items.find((i) => i.kind === "node" && i.id === d.from) as NodeItem | undefined;
          if (n && it?.hasKids) await nodes.setCollapsed(n.id, !n.collapsed);
          else if (n) await addChild(n.id);
        } else if (d.kind === "topic") {
          if (d.mod) {
            const n = new Set(picked);
            n.has(d.topic.id) ? n.delete(d.topic.id) : n.add(d.topic.id);
            setPicked(n);
          } else {
            if (picked.size) setPicked(new Set());
            nav.select({ kind: "topic", id: d.topic.id });
          }
        }
        return;
      }
      if (d.kind === "link") {
        // Vom Plus eines Kastens auf ein anderes Kästchen: das hängt dann darunter
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const leaf = el?.closest("[data-topic]") as HTMLElement | null;
        if (leaf) {
          const t = data?.topics.find((x) => x.id === Number(leaf.dataset.topic));
          if (t) await moveTopic(t, d.from);
          await nodes.setCollapsed(d.from, false);
        } else if (tg?.kind === "node" && tg.id !== d.from) {
          await moveNode(tg.id, d.from);
          await nodes.setCollapsed(d.from, false);
        }
      } else if (d.kind === "topic") {
        const group = groupOf(d.topic);
        if (tg?.kind === "node" && tg.id !== d.topic.node_id) await moveTopics(group, tg.id);
        else if (d.inTree) for (const t of group) await setTopicOffset(t.id, (t.wb_dx ?? 0) + ddx, (t.wb_dy ?? 0) + ddy);
      } else if (d.kind === "node") {
        const n = all.find((x) => x.id === d.id);
        if (tg?.kind === "node" && tg.id !== d.id && tg.id !== n?.parent_id) await moveNode(d.id, tg.id);
        else if (n) await nodes.setOffset(n.id, (n.dx ?? 0) + ddx, (n.dy ?? 0) + ddy);
      }
      clearPv.current = true;
      // falls sich nichts geändert hat und keine neuen Daten kommen
      setTimeout(() => {
        if (clearPv.current) {
          clearPv.current = false;
          setPv(null);
        }
      }, 600);
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
    };
  });

  /** Gezogenes Thema plus alle anderen ausgewählten (wenn es selbst dazugehört) */
  const groupOf = (t: Topic) => (picked.has(t.id) && picked.size > 1 ? (data?.topics ?? []).filter((x) => picked.has(x.id) && x.node_id) : [t]);

  const startPan = (e: RPointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as HTMLElement).closest("[data-node],[data-topic],button,input")) return;
    if (e.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      const w = toWorld(e.clientX, e.clientY);
      setDrag({ kind: "lasso", x0: w.x, y0: w.y, x1: w.x, y1: w.y, add: true });
      return;
    }
    if (picked.size && e.button === 0) setPicked(new Set());
    setDrag({ kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y });
  };

  const linkFrom = drag?.kind === "link" && drag.moved ? (items.find((i) => i.kind === "node" && i.id === drag.from) as NodeItem | undefined) : undefined;
  const dragging = drag && drag.kind !== "pan" && drag.kind !== "lasso" && drag.moved;

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[0.88rem] text-mute">
        <span className="mr-1">Deine Stränge:</span>
        {strands.map((n) => (
          <button key={n.id} onClick={() => setFocus(n.id)} title="Strang-Ansicht öffnen" className={cn("rounded-full px-2.5 py-0.5 text-ink hover:bg-press", focus === n.id ? "bg-press ring-1 ring-acc/60" : "bg-hover")}>
            {n.name}
          </button>
        ))}
        <Popover
          trigger={
            <button className="rounded-full border border-dashed border-line px-2.5 py-0.5 text-dim hover:text-ink">
              + Strang
            </button>
          }
          className="w-[260px]"
        >
          <Input
            autoFocus
            value={newStrand}
            onChange={(e) => setNewStrand(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addStrand(newStrand)}
            placeholder="z. B. Software"
            className="h-8"
          />
          <div className="mt-1.5 px-1 text-[0.8rem] text-dim">Enter legt den Strang an. Claude legt keine eigenen Stränge an.</div>
        </Popover>
        <span className="flex-1" />
        {strands.length > 0 && (
          <Button size="sm" variant="ghost" onClick={sortAll} disabled={busy}>
            <Sparkles size={14} className="text-acc" /> {busy ? "Claude sortiert …" : unplaced.length ? `${unplaced.length} mit Claude einsortieren` : "Mit Claude einsortieren"}
          </Button>
        )}
        <div className="flex items-center rounded-lg bg-hover p-0.5">
          <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + box.current!.clientWidth / 2, box.current!.getBoundingClientRect().top + box.current!.clientHeight / 2, 1 / 1.2)} className="grid h-7 w-7 place-items-center rounded-md hover:bg-press" aria-label="Verkleinern">
            <Minus size={14} />
          </button>
          <span className="w-12 whitespace-nowrap text-center tabular-nums">{Math.round(view.k * 100)} %</span>
          <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + box.current!.clientWidth / 2, box.current!.getBoundingClientRect().top + box.current!.clientHeight / 2, 1.2)} className="grid h-7 w-7 place-items-center rounded-md hover:bg-press" aria-label="Vergrößern">
            <Plus size={14} />
          </button>
        </div>
        <button
          onClick={async () => {
            await nodes.resetOffsets();
            toast("Alles wieder ordentlich angeordnet");
          }}
          title="Verschobene Kacheln wieder automatisch anordnen"
          className="flex items-center gap-1.5 rounded-lg bg-hover px-2.5 py-1 hover:bg-press hover:text-ink"
        >
          <LayoutGrid size={13} /> Ordnen
        </button>
        <button onClick={fit} className="flex items-center gap-1.5 rounded-lg bg-hover px-2.5 py-1 hover:bg-press hover:text-ink">
          <Maximize size={13} /> Alles zeigen
        </button>
      </div>

      <div
        ref={box}
        onPointerDown={startPan}
        className={cn(
          "relative min-h-[420px] flex-1 select-none overflow-hidden rounded-2xl border border-[#2e2d2b] bg-[#232321]",
          drag?.kind === "pan" ? "cursor-grabbing" : "cursor-grab",
        )}
        style={{
          backgroundImage: "radial-gradient(#3a3936 1px, transparent 1.2px)",
          backgroundSize: `${22 * view.k}px ${22 * view.k}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
            {edges.map((e, i) => (
              <path key={i} d={e.d} fill="none" stroke={e.color ?? "#55534e"} strokeOpacity={e.color ? 0.55 : 1} strokeWidth={1.4} strokeLinejoin="round" />
            ))}
            {linkFrom && pt && (
              <path
                d={`M${linkFrom.x + linkFrom.w / 2} ${linkFrom.y + linkFrom.h + 12} L${pt.x} ${pt.y}`}
                fill="none"
                stroke="var(--acc)"
                strokeWidth={1.8 / view.k}
                strokeDasharray={`${6 / view.k} ${5 / view.k}`}
              />
            )}
          </svg>

          {items.map((it) =>
            it.kind === "leaf" ? (
              <div
                key={"t" + it.topic.id}
                data-topic={it.topic.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDrag({ kind: "topic", topic: it.topic, sx: e.clientX, sy: e.clientY, moved: false, inTree: true, mod: e.shiftKey || e.ctrlKey || e.metaKey });
                }}
                className={cn(
                  "absolute flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[9px] border border-line bg-[#2b2b29] px-2.5 text-[14px] hover:border-[#5a5853]",
                  nav.sel?.kind === "topic" && nav.sel.id === it.topic.id && "border-acc/70",
                  picked.has(it.topic.id) && "border-acc bg-[#3a2c26]",
                  drag?.kind === "topic" && drag.moved && pv?.ids.includes(it.topic.id) && "pointer-events-none z-10 shadow-[0_10px_26px_#0009]",
                  !it.open && "text-mute",
                )}
                style={{ left: it.x, top: it.y, height: it.h, minWidth: it.w }}
              >
                <span>{it.topic.name}</span>
                {it.overdue && <span className="h-1.5 w-1.5 rounded-full bg-acc" title="etwas ist überfällig" />}
                {it.open > 0 && <span className="text-dim">{it.open}</span>}
              </div>
            ) : it.id === 0 ? (
              <div
                key="root"
                data-node={0}
                className={cn("serif absolute grid place-items-center rounded-lg text-[17px] font-semibold text-mute", target?.kind === "root" && "outline outline-2 outline-acc")}
                style={{ left: it.x, top: it.y, width: it.w, height: it.h }}
              >
                Meine Arbeit
              </div>
            ) : (
              <NodeBox
                key={"n" + it.id}
                it={it}
                node={all.find((n) => n.id === it.id)!}
                hot={hover === it.id || linkFrom?.id === it.id}
                isTarget={target?.kind === "node" && target.id === it.id && (drag?.kind !== "link" || drag.from !== it.id)}
                editing={editing === it.id}
                dim={drag?.kind === "node" && drag.moved && isInside(it.id, drag.id, all)}
                onHover={(v) => !dragging && setHover(v ? it.id : null)}
                onTabDown={(e) => {
                  e.stopPropagation();
                  setDrag({ kind: "link", from: it.id, sx: e.clientX, sy: e.clientY, moved: false });
                }}
                onBodyDown={(e) => {
                  e.stopPropagation();
                  setDrag({ kind: "node", id: it.id, sx: e.clientX, sy: e.clientY, moved: false });
                }}
                onRename={async (name) => {
                  setEditing(null);
                  if (name.trim()) await nodes.rename(it.id, name);
                }}
                onEdit={() => setEditing(it.id)}
                onOpen={() => setFocus(it.id)}
                onAdd={() => addChild(it.id)}
                onPlus={() => {
                  setHover(null);
                  setAdder({ id: it.id, mode: "aufgabe" });
                }}
                onRemove={() => removeNode(all.find((n) => n.id === it.id)!)}
                onColor={(c) => nodes.setColor(it.id, c)}
              />
            ),
          )}

          {drag?.kind === "lasso" && (
            <div
              className="pointer-events-none absolute rounded-md border border-acc/80 bg-[#d9775720]"
              style={{ left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }}
            />
          )}
          {drag?.kind === "topic" && !drag.inTree && drag.moved && pt && (
            <div className="pointer-events-none absolute rotate-[-3deg] whitespace-nowrap rounded-[9px] border border-acc bg-press px-2.5 py-1 text-[14px] shadow-[0_12px_30px_#000a]" style={{ left: pt.x + 8, top: pt.y + 8 }}>
              {drag.topic.name}
            </div>
          )}
        </div>

        {!strands.length && data && <StrandStart onAdd={addStrand} />}

        {adder &&
          (() => {
            const it = items.find((x) => x.kind !== "leaf" && x.id === adder.id);
            if (!it || it.kind === "leaf") return null;
            return (
              <Adder
                key={adder.id}
                mode={adder.mode}
                path={nodePath(adder.id, all).join(PATH_SEP)}
                left={view.x + (it.x + it.w) * view.k + 22}
                top={view.y + it.y * view.k - 12}
                onMode={(mode) => setAdder({ ...adder, mode })}
                onClose={() => setAdder(null)}
                onCreate={async (name, due) => {
                  const nodeId = adder.id;
                  setAdder(null);
                  await nodes.setCollapsed(nodeId, false);
                  if (adder.mode === "ast") {
                    await nodes.create(name, nodeId);
                    return;
                  }
                  const id = await topics.create({ name });
                  await setTopicNode(id, nodeId);
                  if (due) await tasks.create({ title: name, due, topic_id: id });
                  nav.select({ kind: "topic", id });
                }}
              />
            );
          })()}

        {focus && data && all.some((n) => n.id === focus) && (
          <StrandView nodeId={focus} all={all} topics={data.topics} open={data.open} onOpen={setFocus} onClose={() => setFocus(null)} />
        )}

        {picked.size > 0 && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-line bg-pop px-2 py-1.5 text-[0.88rem] shadow-[0_10px_30px_#0008]"
          >
            <span className="px-1.5">
              {picked.size} {picked.size === 1 ? "Thema" : "Themen"} ausgewählt
            </span>
            <span className="px-1 text-dim">· auf einen Ast ziehen oder</span>
            <button onClick={groupPicked} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-ink hover:bg-hover">
              <FolderPlus size={14} className="text-acc" /> Neuer Ast daraus
            </button>
            <button onClick={() => setPicked(new Set())} className="grid h-7 w-7 place-items-center rounded-lg text-dim hover:bg-hover hover:text-ink" aria-label="Auswahl aufheben">
              <X size={14} />
            </button>
          </div>
        )}

        {strands.length > 0 && unplaced.length > 0 && (
          <div className="absolute bottom-4 left-4 max-h-[40%] w-[230px] overflow-y-auto rounded-xl border border-dashed border-[#4a4844] bg-[#232321ee] px-3 py-2.5 text-[0.86rem]">
            <div className="mb-1.5 font-medium">
              Noch ohne Platz <span className="text-dim">· {unplaced.length}</span>
            </div>
            {unplaced.slice(0, 12).map((t) => (
              <div
                key={t.id}
                data-topic={t.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDrag({ kind: "topic", topic: t, sx: e.clientX, sy: e.clientY, moved: false, inTree: false, mod: false });
                }}
                className="cursor-grab truncate rounded-md px-1 py-0.5 hover:bg-hover"
              >
                {t.name}
              </div>
            ))}
            {unplaced.length > 12 && <div className="px-1 pt-0.5 text-dim">und {unplaced.length - 12} weitere</div>}
            <div className="mt-1 px-1 text-[0.78rem] text-dim">auf einen Ast ziehen</div>
          </div>
        )}
      </div>
    </div>
  );
}

function NodeBox({
  it,
  node,
  hot,
  isTarget,
  editing,
  dim,
  onHover,
  onTabDown,
  onBodyDown,
  onRename,
  onEdit,
  onOpen,
  onAdd,
  onPlus,
  onRemove,
  onColor,
}: {
  it: NodeItem;
  node: TreeNode;
  hot: boolean;
  isTarget: boolean;
  editing: boolean;
  dim: boolean;
  onHover: (v: boolean) => void;
  onTabDown: (e: RPointerEvent) => void;
  onBodyDown: (e: RPointerEvent) => void;
  onRename: (name: string) => void;
  onEdit: () => void;
  onOpen: () => void;
  onAdd: () => void;
  onPlus: () => void;
  onRemove: () => void;
  onColor: (c: string | null) => void;
}) {
  const strand = it.level === 1;
  const t = hot ? 1 : 0;
  const lit = hot || isTarget;
  return (
    <div
      data-node={it.id}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={cn("group absolute", dim && "pointer-events-none z-10 drop-shadow-[0_10px_20px_#0009]")}
      style={{ left: it.x, top: it.y, width: it.w + 20, height: it.h + 34 }}
    >
      <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={it.w} height={it.h}>
        <path
          style={{ d: `path("${blobPath(it.w, it.h, t)}")`, transition: "d .22s cubic-bezier(.3,1.4,.5,1), fill .15s, stroke .15s" } as React.CSSProperties}
          fill={isTarget ? "#3a2c26" : strand ? "#30302e" : "#2e2e2c"}
          stroke={lit ? "var(--acc)" : it.color ? it.color : strand ? "#4a4844" : "#3d3c39"}
          strokeOpacity={lit || !it.color || it.ownColor ? 1 : 0.5}
          strokeWidth={lit ? 1.5 : it.ownColor ? (strand ? 1.8 : 1.5) : 1.2}
        />
      </svg>
      {/* Körper */}
      <div onPointerDown={onBodyDown} onDoubleClick={onOpen} title="Doppelklick: Strang-Ansicht" className="absolute inset-x-0 top-0 grid cursor-move place-items-center px-3 text-center" style={{ height: it.h }}>
        <div className="min-w-0">
          {editing ? (
            <input
              autoFocus
              defaultValue={node.name}
              onFocus={(e) => e.target.select()}
              onPointerDown={(e) => e.stopPropagation()}
              onBlur={(e) => onRename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") onRename(node.name);
              }}
              className={cn("w-full rounded bg-side px-1 text-center outline-none", strand ? "serif text-[17px] font-semibold" : "text-[14px] font-medium")}
            />
          ) : (
            <div className={cn("flex items-center justify-center gap-1.5 leading-tight", strand ? "serif text-[17px] font-semibold" : "text-[14px] font-medium", it.collapsed && !strand && "text-mute")}>
              {it.name}
              {it.overdue && <span className="h-1.5 w-1.5 rounded-full bg-acc" title="etwas ist überfällig" />}
            </div>
          )}
          <div className={cn("mt-0.5 text-[11.5px] leading-tight text-dim", strand && "font-sans")}>{it.sub}</div>
        </div>
      </div>
      {/* Lasche mit Plus: klicken = auf/zu, ziehen = verbinden */}
      <div
        onPointerDown={onTabDown}
        title={it.hasKids ? (it.collapsed ? "Aufklappen · ziehen zum Verbinden" : "Zuklappen · ziehen zum Verbinden") : "Neuer Ast · ziehen zum Verbinden"}
        className="absolute grid cursor-pointer place-items-center text-[15px] font-medium leading-none transition-opacity duration-200"
        style={{ left: it.w / 2 - 30, top: it.h - 3, width: 60, height: 17, opacity: t, color: lit ? "var(--acc)" : "var(--color-ink)", pointerEvents: hot ? "auto" : "none" }}
      >
        {it.hasKids && !it.collapsed ? "−" : "+"}
      </div>
      {/* Lasche rechts: neue Aufgabe oder neuer Ast */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onPlus}
        title="Neue Aufgabe oder neuer Ast"
        className="absolute grid cursor-pointer place-items-center text-[15px] font-medium leading-none transition-opacity duration-200"
        style={{ left: it.w - 1.5, top: it.h / 2 - 16.5, width: 18, height: 30, opacity: t, color: lit ? "var(--acc)" : "var(--color-ink)", pointerEvents: hot ? "auto" : "none" }}
      >
        +
      </div>
      {/* Menü */}
      <div className={cn("absolute -right-2.5 -top-2.5 opacity-0 transition-opacity", hot && "opacity-100")} onPointerDown={(e) => e.stopPropagation()}>
        <Menu
          trigger={
            <button className="grid h-6 w-6 place-items-center rounded-full border border-line bg-pop text-dim hover:text-ink" aria-label="Mehr">
              <MoreHorizontal size={14} />
            </button>
          }
          items={[
            { label: "Ansicht öffnen", icon: <Maximize size={14} />, onSelect: onOpen },
            { label: "Neuer Ast darunter", icon: <Plus size={14} />, onSelect: onAdd },
            { label: "Umbenennen", icon: <Pencil size={14} />, onSelect: onEdit },
            "sep",
            { label: strand ? "Strang löschen" : "Ast löschen", icon: <Trash2 size={14} />, danger: true, onSelect: onRemove },
          ]}
          footer={
            <>
              <div className="my-1 h-px bg-line" />
              <div className="px-2.5 pb-1 pt-0.5 text-[0.75rem] text-dim">Farbe der Umrandung</div>
              <div className="flex items-center gap-1.5 px-2.5 pb-1.5">
                <button
                  onClick={() => onColor(null)}
                  title="Keine Farbe"
                  className={cn("grid h-5 w-5 place-items-center rounded-full border border-line text-dim hover:text-ink", !node.color && "ring-2 ring-ink/70 ring-offset-1 ring-offset-pop")}
                >
                  <X size={11} />
                </button>
                {NODE_COLORS.map((c) => (
                  <button
                    key={c.c}
                    onClick={() => onColor(c.c)}
                    title={c.name}
                    className={cn("h-5 w-5 rounded-full transition-transform hover:scale-110", node.color === c.c && "ring-2 ring-ink/70 ring-offset-1 ring-offset-pop")}
                    style={{ background: c.c }}
                  />
                ))}
              </div>
            </>
          }
        />
      </div>
    </div>
  );
}

function StrandStart({ onAdd }: { onAdd: (n: string) => void }) {
  const [v, setV] = useState("");
  return (
    <div className="absolute left-1/2 top-1/2 w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-card px-6 py-5 text-center" onPointerDown={(e) => e.stopPropagation()}>
      <div className="serif text-[1.35rem] font-medium">Leg zuerst deine Stränge an</div>
      <p className="mt-1.5 text-mute">Das sind die großen Bereiche ganz oben im Baum. Darunter sortiert Claude deine Themen ein, und du hängst um, was nicht passt.</p>
      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
        {["Software", "Installation", "Wartung", "Update"].map((n) => (
          <button key={n} onClick={() => onAdd(n)} className="rounded-full bg-hover px-3 py-1 hover:bg-press">
            + {n}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (onAdd(v), setV(""))} placeholder="Eigener Strang …" className="h-9" />
        <Button onClick={() => (onAdd(v), setV(""))} disabled={!v.trim()}>
          Anlegen
        </Button>
      </div>
    </div>
  );
}

/** Kleines Fenster an der rechten Lasche: neue Aufgabe (Thema) oder neuer Ast */
function Adder({
  mode,
  path,
  left,
  top,
  onMode,
  onClose,
  onCreate,
}: {
  mode: "aufgabe" | "ast";
  path: string;
  left: number;
  top: number;
  onMode: (m: "aufgabe" | "ast") => void;
  onClose: () => void;
  onCreate: (name: string, due: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inp.current?.focus();
  }, [mode]);
  useEffect(() => {
    const h = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", h, true);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("pointerdown", h, true);
      window.removeEventListener("keydown", k);
    };
  }, [onClose]);
  const go = () => name.trim() && onCreate(name.trim(), mode === "aufgabe" && due ? due : null);
  return (
    <div
      ref={ref}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="absolute z-30 w-[330px] rounded-[14px] border border-line bg-pop px-3.5 pb-3.5 pt-3 shadow-[0_16px_40px_#0009]"
      style={{ left, top }}
    >
      <div className="mb-3 flex gap-1 rounded-[10px] bg-side p-[3px] text-[0.84rem]">
        {(
          [
            ["aufgabe", "Neue Aufgabe"],
            ["ast", "Neuer Ast"],
          ] as const
        ).map(([m, l]) => (
          <button key={m} onClick={() => onMode(m)} className={cn("flex-1 rounded-lg py-1.5", mode === m ? "bg-press text-ink" : "text-mute hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>
      <div className="mb-1.5 truncate text-[0.78rem] text-dim">
        unter <span className="text-mute">{path}</span>
      </div>
      <Input
        ref={inp}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && go()}
        placeholder={mode === "aufgabe" ? "Was ist zu tun?" : "Name des Asts"}
        className="h-10"
      />
      <div className="mt-2.5 flex items-center gap-2">
        {mode === "aufgabe" && (
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            title="Frist (optional)"
            className="h-8 rounded-lg border border-line bg-transparent px-2 text-[0.82rem] text-mute outline-none [color-scheme:dark]"
          />
        )}
        <span className="flex-1" />
        <span className="text-[0.78rem] text-dim">Enter</span>
        <Button size="sm" variant="primary" onClick={go} disabled={!name.trim()}>
          Anlegen
        </Button>
      </div>
      {mode === "aufgabe" && <div className="mt-2.5 text-[0.76rem] leading-snug text-dim">Nur der Name reicht. Danach geht rechts die Detailspalte auf, dort trägst du Beschreibung und Punkte ein.</div>}
    </div>
  );
}
