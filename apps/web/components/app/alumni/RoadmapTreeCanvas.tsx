'use client';
import './alumni.styles.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InterviewTopic } from '@fecpc/contracts';
import { HighlightMatch } from './HighlightMatch';

// Shared with RoadmapEditor so both draw the same tree.
export const NODE_W = 200;
export const NODE_H = 92;
const GAP_X = 32;
const GAP_Y = 56;
const PAD = 24; // room for the editor's + buttons, which stick out of a box
const MIN_FIT = 0.5;

type TreeNode = { key: string; parentKey: string | null };
export type Box = { x: number; y: number };

/**
 * Tidy tree: leaves take consecutive slots left to right and every parent is centred over its
 * children. Sibling order is array order. A node whose parent is missing (e.g. filtered out by a
 * search) becomes a root. `horizontal`: depth runs left to right and leaves stack top to bottom.
 */
export function layoutTree(
  nodes: TreeNode[],
  horizontal = false,
): {
  pos: Map<string, Box>;
  width: number;
  height: number;
} {
  const keys = new Set(nodes.map((n) => n.key));
  const kids = new Map<string | null, TreeNode[]>();
  for (const n of nodes) {
    const p = n.parentKey && keys.has(n.parentKey) ? n.parentKey : null;
    kids.set(p, [...(kids.get(p) ?? []), n]);
  }
  const pos = new Map<string, Box>();
  let slot = 0;
  const place = (n: TreeNode, depth: number): number => {
    const cs = kids.get(n.key) ?? [];
    const x = cs.length
      ? (() => {
          const xs = cs.map((c) => place(c, depth + 1));
          return (xs[0]! + xs[xs.length - 1]!) / 2;
        })()
      : slot++ * (horizontal ? NODE_H + GAP_X : NODE_W + GAP_X);
    const d = depth * (horizontal ? NODE_W + GAP_Y : NODE_H + GAP_Y);
    pos.set(n.key, horizontal ? { x: d + PAD, y: x + PAD } : { x: x + PAD, y: d + PAD });
    return x;
  };
  for (const r of kids.get(null) ?? []) place(r, 0);
  const boxes = [...pos.values()];
  return {
    pos,
    width: Math.max(...boxes.map((b) => b.x), 0) + NODE_W + PAD,
    height: Math.max(...boxes.map((b) => b.y), 0) + NODE_H + PAD,
  };
}

/** Parent bottom-centre to child top-centre (horizontal: right-middle to left-middle), as an elbow. */
export function edgePath(p: Box, c: Box, horizontal = false): string {
  if (horizontal) {
    const x1 = p.x + NODE_W;
    const mid = x1 + GAP_Y / 2;
    return `M${x1} ${p.y + NODE_H / 2}H${mid}V${c.y + NODE_H / 2}H${c.x}`;
  }
  const px = p.x + NODE_W / 2;
  const cx = c.x + NODE_W / 2;
  const y1 = p.y + NODE_H;
  const mid = y1 + GAP_Y / 2;
  return `M${px} ${y1}V${mid}H${cx}V${c.y}`;
}

/** Scales its content to fit the available width (and most of the screen height); −/+ override. */
const clampZoom = (z: number) => Math.round(Math.min(1.5, Math.max(0.3, z)) * 100) / 100;

/**
 * The tree's viewport: it scrolls (wheel, touch swipe), pans by dragging with a mouse, and zooms with
 * the buttons, Ctrl/⌘ + wheel (a trackpad pinch sends the same) or a two-finger pinch on phones.
 * It opens fitted to its width; "Fit" returns there.
 */
export function TreeFrame({
  width,
  height,
  legend,
  children,
}: Readonly<{ width: number; height: number; legend?: ReactNode; children: ReactNode }>) {
  const ref = useRef<HTMLDivElement>(null);
  const [availW, setAvailW] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null); // null = fit
  const fit = availW ? Math.max(MIN_FIT, Math.min(1, availW / width)) : 1;
  const scale = zoom ?? fit;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setAvailW(el.clientWidth - 2 * 16);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom keeping the point under (cx, cy) — viewport coordinates — where it is.
  const zoomAt = (next: number, cx?: number, cy?: number) => {
    const el = ref.current;
    const old = scaleRef.current;
    const z = clampZoom(next);
    if (!el || z === old) return;
    const r = el.getBoundingClientRect();
    const px = cx === undefined ? el.clientWidth / 2 : cx - r.left;
    const py = cy === undefined ? el.clientHeight / 2 : cy - r.top;
    const x = (el.scrollLeft + px) / old,
      y = (el.scrollTop + py) / old;
    scaleRef.current = z;
    setZoom(z);
    requestAnimationFrame(() => {
      el.scrollLeft = x * z - px;
      el.scrollTop = y * z - py;
    });
  };

  // Ctrl/⌘ + wheel zooms; a plain wheel scrolls as usual. Not passive, so the page itself does not zoom.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(scaleRef.current * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Mouse: drag the background to pan. Touch: one finger scrolls natively, two fingers pinch-zoom.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  return (
    <div className="ln-canvas">
      <div className="ln-canvas-bar">
        <div className="ln-legend">{legend}</div>
        <div role="group" aria-label="Zoom" className="flex gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => zoomAt(scale - 0.1)}
            className="btn xs line ln-zoom"
          >
            −
          </button>
          <button
            type="button"
            aria-label="Fit to width"
            title="Fit to width"
            onClick={() => {
              setZoom(null);
              ref.current?.scrollTo({ left: 0, top: 0 });
            }}
            className="btn xs line"
          >
            {zoom === null ? 'Fit' : `${Math.round(scale * 100)}%`}
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => zoomAt(scale + 0.1)}
            className="btn xs line ln-zoom"
          >
            +
          </button>
        </div>
      </div>
      <div
        ref={ref}
        className={`ln-canvas-in${drag.current ? ' drag' : ''}`}
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (e.pointerType === 'touch') {
            if (pointers.current.size === 2) pinch.current = { d: dist(), z: scaleRef.current };
            return;
          }
          if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, input')) return;
          const el = ref.current!;
          drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
          el.setPointerCapture(e.pointerId);
          el.classList.add('drag');
        }}
        onPointerMove={(e) => {
          if (pointers.current.has(e.pointerId))
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pinch.current && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            zoomAt(
              (pinch.current.z * dist()) / pinch.current.d,
              (a!.x + b!.x) / 2,
              (a!.y + b!.y) / 2,
            );
            return;
          }
          const d = drag.current;
          if (!d) return;
          ref.current!.scrollLeft = d.l - (e.clientX - d.x);
          ref.current!.scrollTop = d.t - (e.clientY - d.y);
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
          drag.current = null;
          ref.current?.classList.remove('drag');
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
          drag.current = null;
          ref.current?.classList.remove('drag');
        }}
      >
        <div className="relative" style={{ width: width * scale, height: height * scale }}>
          <div
            className="top-0 left-0 absolute [transform-origin:0_0]"
            style={{ width, height, transform: `scale(${scale})` }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TreeEdges({
  nodes,
  pos,
  width,
  height,
  horizontal = false,
}: Readonly<{
  nodes: TreeNode[];
  pos: Map<string, Box>;
  width: number;
  height: number;
  horizontal?: boolean;
}>) {
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      className="inset-0 absolute pointer-events-none"
    >
      {nodes.map((n) => {
        const p = n.parentKey ? pos.get(n.parentKey) : undefined;
        const c = pos.get(n.key);
        return p && c ? (
          <path
            key={n.key}
            d={edgePath(p, c, horizontal)}
            fill="none"
            stroke="var(--line2, #0B0B0B)"
            strokeWidth="2"
            className="ln-edge"
            pathLength={1}
          />
        ) : null;
      })}
    </svg>
  );
}

export function RoadmapTreeCanvas({
  topics,
  activeTopicId,
  onSelectTopic,
  highlightQuery = '',
  horizontal = false,
}: {
  readonly horizontal?: boolean;
  readonly topics: InterviewTopic[];
  readonly activeTopicId: number | null;
  readonly onSelectTopic: (topic: InterviewTopic) => void;
  readonly highlightQuery?: string;
}) {
  const nodes = topics.map((t) => ({
    key: String(t.id),
    parentKey: t.parent_id ? String(t.parent_id) : null,
    topic: t,
  }));
  const { pos, width, height } = layoutTree(nodes, horizontal);

  // "Next": the first topic, in roadmap order, that still has problems to solve.
  const next = topics.find(
    (t) => Number(t.totalCount || 0) > 0 && Number(t.solvedCount || 0) < Number(t.totalCount || 0),
  )?.id;
  const legend = (
    <>
      <span>
        <i className="done" />
        done
      </span>
      <span>
        <i className="cur" />
        next
      </span>
      <span>
        <i className="new" />
        not started
      </span>
    </>
  );

  return (
    <TreeFrame width={width} height={height} legend={legend}>
      <TreeEdges nodes={nodes} pos={pos} width={width} height={height} horizontal={horizontal} />
      {nodes.map(({ key, topic }, i) => {
        const b = pos.get(key);
        if (!b) return null;
        const isSelected = activeTopicId === topic.id;
        const total = Number(topic.totalCount || 0);
        const solved = Number(topic.solvedCount || 0);
        const pct = total > 0 ? Math.round((solved / total) * 100) : 0;
        const done = total > 0 && solved === total;
        const cur = topic.id === next;
        const status = done
          ? 'Done'
          : cur
            ? 'Next'
            : solved > 0
              ? 'In progress'
              : total === 0
                ? 'No problems yet'
                : 'Not started';
        return (
          <button
            key={key}
            type="button"
            title={topic.description ? `${topic.name} — ${topic.description}` : topic.name}
            aria-pressed={isSelected}
            aria-label={`${topic.name}, ${solved} of ${total} solved`}
            onClick={() => onSelectTopic(topic)}
            className={`ln-node${done ? ' done' : cur ? ' cur' : solved ? '' : ' new'}${isSelected ? ' sel' : ''}`}
            style={{
              left: b.x,
              top: b.y,
              width: NODE_W,
              height: NODE_H,
              animationDelay: `${Math.min(i, 20) * 0.04}s`,
            }}
          >
            <span className="ln-node-s">{status}</span>
            <b className="ln-node-n">
              <HighlightMatch text={topic.name} query={highlightQuery} />
            </b>
            {total > 0 && (
              <span className="ln-node-m">
                {solved}/{total}
              </span>
            )}
            <span className="shx-bar ln-node-bar">
              <i style={{ width: `${pct}%`, background: 'var(--tone-good)' }} />
            </span>
          </button>
        );
      })}
    </TreeFrame>
  );
}

export default RoadmapTreeCanvas;
