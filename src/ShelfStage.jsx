// Bücherregal: Gesamtübersicht (Canvas) und Nahansicht (DOM) mit identischem Regalplan, nur anders skaliert.
// Die Bühne folgt einem Ziel { groupBy, colored, mode, focusId | point, … } und animiert dorthin.
import { dur } from "./motion.js";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { inkVar } from "./clusters.js";
import { GROUPINGS, COLOR, onBurnList } from "./groupings.js";

export const nf = new Intl.NumberFormat("de-DE");

// Regalplan in Einheiten: Buchbreite 1, Höhe √2, Abstand zwischen Büchern, Platz für einen Trenner, Zeilenabstand.
const DIN = Math.SQRT2,
  GAP = 0.12,
  DIV = 1,
  ROWGAP = 0.12;
const OV = { top: 16, lab: 15, bottom: 16 }; // Gesamtübersicht: Rand oben (für die erste Beschriftung), Beschriftungshöhe, Rand unten (px)
const sideFor = (W) => (W < 700 ? 10 : 24);
export const NEAR = { top: 34, lab: 26, pad: 40, n: 5, base: 200 }; // Nahansicht: Rand oben, Beschriftung, Rand, sichtbare Bücher, Cover-Grundgröße
// Nahansicht: px je Einheit so, dass etwa NEAR.n Bücher (mit Abstand) in die Breite passen; Cover-Inhalt skaliert mit (--k)
const nearS = (W) =>
  Math.round(Math.max(150, Math.min(480, W / (NEAR.n * (1 + GAP)))));
const rowPx = (s) => s * (DIN + ROWGAP);
const MINI_W = 260,
  MINI_HMAX = 180;
// Nahansicht per Tastatur geöffnet → danach Fokus auf das erste sichtbare Buch
let kbdZoom = false;
const ZOOM_MS = dur(900),
  OUT_MS = dur(650),
  TWEEN_MS = dur(900);

export const makeSeq = (B, groupBy) =>
  GROUPINGS[groupBy][1](B)
    .filter((g) => g.books.length)
    .flatMap((g) => [
      { divider: true, group: g },
      ...g.books.map((b) => ({ b, group: g })),
    ]);

/** Fortlaufender Fluss mit Zeilenumbruch bei `cap` Einheiten; Trenner und Bücher belegen gleich breite Plätze,
 *  daher hat jede volle Zeile gleich viele Plätze und das Regal rechts eine gerade Kante */
function flow(seq, cap) {
  const pos = new Array(seq.length),
    rows = [];
  let x = 0,
    row = 0;
  seq.forEach((it, i) => {
    if (x > 0 && x + 1 > cap) {
      row++;
      x = 0;
    }
    if (!rows[row]) rows[row] = [];
    rows[row].push(i);
    pos[i] = { x, row };
    x += 1 + GAP;
  });
  return { pos, rows, nRows: row + 1, cap };
}

/** Größte Buchbreite (px), bei der das ganze Regal in W × H passt */
function fitOverview(seq, W, H) {
  let lo = 1,
    hi = 80;
  for (let k = 0; k < 28; k++) {
    const s = (lo + hi) / 2;
    const f = flow(seq, W / s);
    if (OV.top + f.nRows * rowPx(s) <= H) lo = s;
    else hi = s;
  }
  return { s: lo, ...flow(seq, W / lo) };
}

const cssVar = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const resolve = (c) => (c.startsWith("var(") ? cssVar(c.slice(4, -1)) : c);
const rgb = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Farben je Thema (aufgelöst) + Schriftfarbe; neu bei Wechsel hell/dunkel und (Dev) nach Änderung der CSS */
export function useColors() {
  const [theme, setTheme] = useState(0);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setTheme((t) => t + 1);
    mq.addEventListener("change", on);
    import.meta.hot?.on("vite:afterUpdate", on);
    return () => {
      mq.removeEventListener("change", on);
      import.meta.hot?.off?.("vite:afterUpdate", on);
    };
  }, []);
  return useMemo(() => {
    const fill = new Map([...COLOR].map(([k, v]) => [k, resolve(v)]));
    const ink = new Map([...fill].map(([k]) => [k, resolve(inkVar(k))]));
    return {
      fill,
      ink,
      plain: cssVar("--book-plain") || "#b5b5b5",
      text: cssVar("--text-primary"),
      surface: cssVar("--surface-1"),
      theme,
    };
  }, [theme]);
}

/** Regal (Bücher + Trenner) in ein Canvas zeichnen; s = px je Einheit, top = Rand oben, lab = Beschriftungshöhe (0 = ohne Text) */
function drawShelf(ctx, seq, L, s, top, lab, colors, fillOf, dim, font) {
  const rh = rowPx(s),
    h = s * DIN,
    bw = Math.max(1.5, s * 0.08);
  const barX = (p) => (p.x + DIV / 2) * s - bw / 2;
  seq.forEach((it, i) => {
    if (it.divider) return;
    const p = L.pos[i];
    ctx.globalAlpha = dim && dim(it.b) ? 0.12 : 1;
    ctx.fillStyle = fillOf(it.b);
    ctx.fillRect(p.x * s, top + p.row * rh, s, h);
  });
  ctx.globalAlpha = 1;
  let lastEnd = { row: -1, x: -Infinity };
  seq.forEach((it, i) => {
    if (!it.divider) return;
    const p = L.pos[i],
      x = barX(p),
      y = top + p.row * rh;
    ctx.fillStyle = colors.text;
    ctx.fillRect(x, y - (lab >= 8 ? lab : 0), bw, h + (lab >= 8 ? lab : 0));
    if (lab >= 8 && (p.row !== lastEnd.row || x > lastEnd.x)) {
      ctx.font = `500 ${Math.min(11, lab - 4)}px ${font}`;
      const label = it.group.label,
        tw = ctx.measureText(label).width;
      // am Zeilenende links vom Trenner, damit nichts abgeschnitten wird
      const lx = x + bw + tw + 8 > L.cap * s ? x - tw - 8 : x + bw;
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = colors.surface;
      ctx.fillRect(lx, y - lab, tw + 8, lab);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.text;
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx + 4, y - lab / 2 + 0.5);
      lastEnd = { row: p.row, x: Math.max(lx + tw + 12, x + bw) };
    }
  });
}

function setupCanvas(cv, W, H) {
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + "px";
    cv.style.height = H + "px";
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return ctx;
}

// Gesamtübersicht (Canvas)
const Overview = memo(function Overview({
  seq,
  L,
  colors,
  colored,
  dim,
  stage,
  interactive,
  onPick,
}) {
  const cv = useRef(null),
    prev = useRef(null),
    raf = useRef(0);
  const [hover, setHover] = useState(null);
  const rh = rowPx(L.s);
  const width = L.cap * L.s,
    height = OV.top + L.nRows * rh;

  useEffect(() => {
    const W = stage.W,
      H = stage.H;
    const ctx = setupCanvas(cv.current, W, H);
    const dpr = window.devicePixelRatio || 1,
      side = stage.side;
    ctx.setTransform(dpr, 0, 0, dpr, dpr * side, 0);
    const fillOf = (b) => (colored ? colors.fill.get(b.cl) : colors.plain);
    const font = "'Jost', system-ui, sans-serif";
    const next = new Map();
    seq.forEach((it, i) => {
      if (it.divider) return;
      const p = L.pos[i];
      next.set(it.b.id, {
        x: p.x * L.s,
        y: OV.top + p.row * rh,
        c: rgb(fillOf(it.b)),
        a: dim && dim(it.b) ? 0.12 : 1,
      });
    });
    const from = prev.current;
    prev.current = { m: next, s: L.s };
    const final = () => {
      ctx.clearRect(-side, 0, W, H);
      drawShelf(ctx, seq, L, L.s, OV.top, OV.lab, colors, fillOf, dim, font);
    };
    const same = (o, n) =>
      o &&
      o.x === n.x &&
      o.y === n.y &&
      o.a === n.a &&
      o.c.every((v, k) => v === n.c[k]);
    if (!from || [...next].every(([id, n]) => same(from.m.get(id), n))) {
      final();
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / TWEEN_MS),
        e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      ctx.clearRect(-side, 0, W, H);
      const s = from.s + (L.s - from.s) * e,
        h = s * DIN;
      for (const [id, n] of next) {
        const o = from.m.get(id) ?? n;
        ctx.globalAlpha = o.a + (n.a - o.a) * e;
        ctx.fillStyle = `rgb(${o.c.map((v, k) => Math.round((v + (n.c[k] - v) * e) * 255)).join(",")})`;
        ctx.fillRect(o.x + (n.x - o.x) * e, o.y + (n.y - o.y) * e, s, h);
      }
      ctx.globalAlpha = 1;
      if (t < 1) raf.current = requestAnimationFrame(step);
      else final();
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [seq, L, colors, colored, dim, stage, rh]);

  const boxW = (stage.W / stage.S) * L.s,
    boxH = (stage.H / rowPx(stage.S)) * rh;
  const onMove = (e) => {
    if (!interactive) return;
    const r = cv.current.getBoundingClientRect(),
      x = e.clientX - r.left - stage.side,
      y = e.clientY - r.top;
    const row = Math.floor((y - OV.top) / rh),
      ux = x / L.s;
    const i = L.rows[row]?.find(
      (j) => !seq[j].divider && ux >= L.pos[j].x && ux <= L.pos[j].x + 1,
    );
    setHover(
      y <= height
        ? { x, y, b: i != null ? seq[i].b : null, cx: e.clientX, cy: e.clientY }
        : null,
    );
  };
  return (
    <div
      className={`ov${interactive ? " interactive" : ""}`}
      style={{ width: stage.W, height: stage.H }}
    >
      <canvas
        ref={cv}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          if (!interactive) return;
          const r = cv.current.getBoundingClientRect();
          onPick?.(
            (e.clientX - r.left - stage.side) / L.s,
            (e.clientY - r.top - OV.top) / rh,
          );
        }}
        tabIndex={interactive ? 0 : undefined}
        onKeyDown={(e) => {
          if (!interactive || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          kbdZoom = true;
          onPick?.(0, 0.5);
        }}
        role={interactive ? "button" : "img"}
        aria-label={`Bücherregal mit ${nf.format(seq.filter((it) => !it.divider).length)} Einträgen${interactive ? ". Öffnet die Nahansicht; dort mit Tab von Buch zu Buch, Enter dreht ein Buch um." : ""}`}
      />
      {hover && (
        <div
          className="ov-frame"
          style={{
            left:
              stage.side +
              Math.max(0, Math.min(hover.x - boxW / 2, width - boxW)),
            top: Math.max(0, Math.min(hover.y - boxH / 2, height - boxH)),
            width: boxW,
            height: boxH,
          }}
        />
      )}
      {hover?.b && (
        <div
          className="shelf-tip"
          style={{
            left: Math.min(hover.cx + 14, window.innerWidth - 280),
            top: Math.min(hover.cy + 16, window.innerHeight - 80),
          }}
        >
          {(hover.b.author_first || hover.b.author_last) && (
            <span>
              {[hover.b.author_first, hover.b.author_last]
                .filter(Boolean)
                .join(" ")}
            </span>
          )}
          <b>{hover.b.title}</b>
        </div>
      )}
    </div>
  );
});

// Nahansicht
// Duplex-Porträts: Graustufen des Fotos → Verlauf von der dunklen zur hellen Cover-Farbe (Hintergrund/Schrift)
function DuotoneDefs({ colors }) {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
    >
      <defs>
        {[...colors.fill].map(([k, f]) => {
          const a = rgb(f),
            c = rgb(colors.ink.get(k));
          const [dark, light] = luma(a) <= luma(c) ? [a, c] : [c, a];
          return (
            <filter key={k} id={`duo-${k}`} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
              />
              <feComponentTransfer>
                {["R", "G", "B"].map((ch, i) => {
                  const F = `feFunc${ch}`;
                  return (
                    <F
                      key={ch}
                      type="table"
                      tableValues={`${dark[i].toFixed(3)} ${light[i].toFixed(3)}`}
                    />
                  );
                })}
              </feComponentTransfer>
            </filter>
          );
        })}
      </defs>
    </svg>
  );
}

// Papier-Texturen: Bücher der Schwarzen Listen 1933 bekommen je Buch fest eine der Brand-Texturen
const IMG = import.meta.env.BASE_URL + "img/";
const TEX_BURNED = ["burned.jpg", "burned-1.jpg"],
  TEX_STD = "standard.jpg";
const hash = (n) => {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};
export const textureOf = (b) =>
  IMG + (onBurnList(b) ? TEX_BURNED[hash(b.id) % TEX_BURNED.length] : TEX_STD);

export function CoverFace({ b }) {
  const who = [b.author_first, b.author_last].filter(Boolean).join(" ");
  const img = b.a?.image_thumb;
  return (
    <>
      <div className="cv-head">
        <span className="cv-author">{who || "ohne Autor*in"}</span>
        <span className="cv-title">{b.title}</span>
      </div>
      {img && (
        <img
          className="cv-portrait"
          src={img}
          alt=""
          loading="lazy"
          draggable={false}
          style={{ filter: `url(#duo-${b.cl})` }}
        />
      )}
      <span className="cv-year">
        {b.pub_year ?? (b.ban_scope === "Gesamtwerk" ? "" : "o. J.")}
      </span>
      {b.place_name && <span className="cv-place">{b.place_name}</span>}
      <span
        className="cv-tex"
        style={{ backgroundImage: `url(${textureOf(b)})` }}
        aria-hidden="true"
      />
    </>
  );
}

const Cover = memo(function Cover({
  b,
  x,
  y,
  s,
  fill,
  ink,
  dim,
  hit,
  open,
  clickable,
}) {
  return (
    <div
      className={`cover${b.a?.image_thumb ? " has-img" : ""}${dim ? " dim" : ""}${hit ? " hit" : ""}${open ? " lifted" : ""}${clickable ? " clickable" : ""}`}
      data-id={b.id}
      {...(clickable && !dim
        ? {
            tabIndex: 0,
            role: "button",
            "aria-label": `${[b.author_first, b.author_last].filter(Boolean).join(" ") || "ohne Autor*in"}: ${b.title}${b.pub_year ? ` (${b.pub_year})` : ""}. Rückseite öffnen`,
          }
        : {})}
      style={{
        left: x,
        top: y,
        width: s,
        height: s * DIN,
        background: fill,
        color: ink,
        "--k": s / NEAR.base,
      }}
    >
      <CoverFace b={b} />
    </div>
  );
});

const nearSize = (L, stage) => {
  const rh = rowPx(stage.S);
  return {
    rh,
    totalW: L.cap * stage.S + 2 * NEAR.pad,
    totalH: NEAR.top + L.nRows * rh + NEAR.pad,
  };
};
const clampView = (v, L, stage) => {
  const { totalW, totalH } = nearSize(L, stage);
  return {
    x:
      totalW <= stage.W
        ? (totalW - stage.W) / 2
        : Math.max(0, Math.min(v.x, totalW - stage.W)),
    y:
      totalH <= stage.H
        ? (totalH - stage.H) / 2
        : Math.max(0, Math.min(v.y, totalH - stage.H)),
  };
};

function Near({
  seq,
  L,
  colors,
  dim,
  stage,
  view,
  setView,
  anim,
  setAnim,
  hitId,
  openId,
  interactive,
  clickIds,
  onOpen,
  onOverview,
}) {
  const box = useRef(null),
    drag = useRef(null),
    mini = useRef(null);
  const { rh, totalW, totalH } = nearSize(L, stage);
  const clamp = useCallback((v) => clampView(v, L, stage), [L, stage]);
  const move = useCallback(
    (dx, dy, animate) => {
      setAnim(animate);
      setView((v) => clamp({ x: v.x + dx, y: v.y + dy }));
    },
    [clamp, setView, setAnim],
  );

  useEffect(() => {
    if (!interactive || !kbdZoom) return;
    kbdZoom = false;
    const t = setTimeout(() => {
      const o = box.current?.getBoundingClientRect();
      const el =
        o &&
        [...box.current.querySelectorAll(".cover[tabindex]")].find((c) => {
          const r = c.getBoundingClientRect();
          return (
            r.left >= o.left &&
            r.right <= o.right &&
            r.top >= o.top &&
            r.bottom <= o.bottom
          );
        });
      el?.focus({ preventScroll: true });
    }, 50);
    return () => clearTimeout(t);
  }, [interactive]);

  // Pfeiltasten (mit Umschalt: ganze Bildschirmbreite), Esc zurück zur Gesamtübersicht
  useEffect(() => {
    if (!interactive) return;
    const on = (e) => {
      if (e.key === "Escape" && !document.querySelector(".flip")) {
        document.activeElement?.blur?.();
        onOverview();
        return;
      }
      if (
        document.querySelector(".flip") ||
        e.target.closest?.("input, select, textarea")
      )
        return;
      const f = e.shiftKey ? 0.9 : 0.45;
      const d = {
        ArrowLeft: [-stage.W * f, 0],
        ArrowRight: [stage.W * f, 0],
        ArrowUp: [0, -rh],
        ArrowDown: [0, rh],
      }[e.key];
      if (d) {
        e.preventDefault();
        move(d[0], e.shiftKey ? d[1] * 2 : d[1], true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [interactive, move, stage, rh, onOverview]);

  useEffect(() => {
    if (!interactive) return;
    const el = box.current;
    const on = (e) => {
      e.preventDefault();
      move(
        e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX,
        e.shiftKey ? 0 : e.deltaY,
        false,
      );
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [interactive, move]);

  // Ziehen; ohne Bewegung zählt es als Klick auf das Cover
  const onDown = (e) => {
    if (!interactive || e.button !== 0) return;
    const el = e.target.closest(".cover.clickable");
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      vx: view.x,
      vy: view.y,
      moved: false,
      id: el?.dataset.id,
      rect: el?.getBoundingClientRect(),
    };
    box.current.setPointerCapture(e.pointerId);
  };
  const onPMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    setAnim(false);
    setView(clamp({ x: d.vx - dx, y: d.vy - dy }));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && d.id) onOpen?.(Number(d.id), d.rect);
  };

  const r0 = Math.max(0, Math.floor((view.y - NEAR.top) / rh) - 1),
    r1 = Math.min(
      L.nRows - 1,
      Math.floor((view.y - NEAR.top + stage.H) / rh) + 1,
    );
  const xMin = view.x - stage.W * 0.6 - NEAR.pad,
    xMax = view.x + stage.W * 1.6;
  const items = [];
  for (let r = r0; r <= r1; r++) {
    const top = NEAR.top + r * rh;
    const row = L.rows[r];
    row.forEach((i) => {
      const it = seq[i],
        x = NEAR.pad + L.pos[i].x * stage.S;
      if (x + stage.S * DIV < xMin || x > xMax) return;
      if (it.divider) {
        const hits =
          dim && interactive
            ? it.group.books.filter((b) => !dim(b)).length
            : null;
        // Gruppenschild auf dem Buchplatz des Trenners, am Cover-Raster ausgerichtet:
        // Anzahl auf Höhe der Autor*in, Name auf Höhe des Titels, Pfeil auf Höhe von Jahr/Ort
        items.push(
          <div
            key={"d" + i}
            className="sep"
            style={{
              left: x,
              top,
              width: stage.S,
              height: stage.S * DIN,
              "--k": stage.S / NEAR.base,
            }}
          >
            <span className="sep-count">
              {nf.format(it.group.books.length)}{" "}
              {it.group.books.length === 1 ? "Eintrag" : "Einträge"}
              {hits != null ? ` · ${nf.format(hits)} sichtbar` : ""}
            </span>
            <span className="sep-name">{it.group.label}</span>
            {/* Pfeil: viewBox auf die Pfeilform zugeschnitten → Höhe = Versalhöhe */}
            <svg className="sep-arrow" viewBox="4 4 16 16" aria-hidden="true">
              <path d="M16.175 13H4v-2h12.175l-5.6-5.6L12 4l8 8-8 8-1.425-1.4z" />
            </svg>
          </div>,
        );
        return;
      }
      items.push(
        <Cover
          key={it.b.id}
          b={it.b}
          x={x}
          y={top}
          s={stage.S}
          fill={colors.fill.get(it.b.cl)}
          ink={colors.ink.get(it.b.cl)}
          dim={dim ? dim(it.b) : false}
          hit={hitId === it.b.id}
          open={openId === it.b.id}
          clickable={interactive || !!clickIds?.includes(it.b.id)}
        />,
      );
    });
  }

  const m = Math.min(
    Math.min(MINI_W, stage.W * 0.42) / totalW,
    MINI_HMAX / totalH,
  );
  const miniW = totalW * m,
    miniH = totalH * m;
  useEffect(() => {
    if (!interactive) return;
    const ctx = setupCanvas(mini.current, miniW, miniH);
    ctx.translate(NEAR.pad * m, 0);
    drawShelf(
      ctx,
      seq,
      L,
      stage.S * m,
      NEAR.top * m,
      0,
      colors,
      (b) => colors.fill.get(b.cl),
      dim,
      "",
    );
  }, [interactive, seq, L, colors, dim, m, miniW, miniH, stage]);
  const miniDrag = useRef(false);
  const miniTo = (e) => {
    const r = mini.current.getBoundingClientRect();
    setAnim(!miniDrag.current);
    setView(
      clamp({
        x: (e.clientX - r.left) / m - stage.W / 2,
        y: (e.clientY - r.top) / m - stage.H / 2,
      }),
    );
  };

  return (
    <>
      <div
        ref={box}
        className={`near${interactive ? " interactive" : ""}`}
        style={{ height: stage.H }}
        onPointerDown={onDown}
        onPointerMove={onPMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          const el = e.target.closest?.(".cover.clickable");
          if (!el) return;
          e.preventDefault();
          onOpen?.(Number(el.dataset.id), el.getBoundingClientRect());
        }}
        onFocus={(e) => {
          // per Tab erreichtes Cover ins Bild holen (der Browser würde sonst den Container verschieben)
          const el = e.target;
          if (!interactive || !el.matches?.(".cover:focus-visible")) return;
          box.current.scrollLeft = box.current.scrollTop = 0;
          const r = el.getBoundingClientRect(),
            o = box.current.getBoundingClientRect();
          const dx =
            r.left < o.left
              ? r.left - o.left - 24
              : r.right > o.right
                ? r.right - o.right + 24
                : 0;
          const dy =
            r.top < o.top
              ? r.top - o.top - 24
              : r.bottom > o.bottom
                ? r.bottom - o.bottom + 24
                : 0;
          if (dx || dy) move(dx, dy, true);
        }}
        onClick={
          interactive
            ? undefined
            : (e) => {
                // nicht bedienbare Bühne (Story): nur einzeln freigegebene Bücher (clickIds) lassen sich öffnen
                const el = e.target.closest(".cover.clickable");
                if (el)
                  onOpen?.(Number(el.dataset.id), el.getBoundingClientRect());
              }
        }
      >
        <div
          className={`near-inner${anim ? " anim" : ""}`}
          style={{
            width: totalW,
            height: totalH,
            transform: `translate(${-view.x}px, ${-view.y}px)`,
          }}
        >
          {items}
        </div>
      </div>
      {interactive && (
        <button
          className="zoom-out"
          onClick={onOverview}
          title="Zurück zur Gesamtübersicht (Esc)"
        >
          <span className="ms" aria-hidden="true">
            zoom_out
          </span>
          Gesamtübersicht
        </button>
      )}
      {interactive && (
        <div className="minimap">
          <div
            className="mini-map"
            style={{ width: miniW, height: miniH }}
            onPointerDown={(e) => {
              miniDrag.current = false;
              e.currentTarget.setPointerCapture(e.pointerId);
              miniTo(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons) {
                miniDrag.current = true;
                miniTo(e);
              }
            }}
          >
            <canvas ref={mini} aria-label="Position im Regal" />
            <div
              className="mini-frame"
              style={{
                left: Math.max(0, view.x * m),
                top: Math.max(0, view.y * m),
                width: Math.min(miniW, stage.W * m),
                height: Math.min(miniH, stage.H * m),
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

// Bühne
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = () =>
  new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const EASE = "cubic-bezier(.65,0,.35,1)";

/**
 * target: { groupBy, colored, mode: 'overview' | 'near', focusId?, point?: { ux, rowf }, fx?: 0..1, avoidLeft?, avoidBottom? (px), pan?, nonce? }
 * dim(b) → true = abgeblendet; interactive = Ziehen, Tasten, Klicks, Übersichtskarte
 * clickIds: Buch-IDs, die sich auch ohne interactive in der Nahansicht per Klick öffnen lassen (Story)
 */
export function ShelfStage({
  B,
  colors,
  target,
  dim,
  interactive = false,
  clickIds,
  hitId,
  openId,
  onOpen,
  onPick,
  onOverview,
  className = "",
}) {
  const wrap = useRef(null);
  const [stage, setStage] = useState(null);
  const [shown, setShown] = useState({
    groupBy: target.groupBy,
    colored: target.colored,
  });
  const [mode, setMode] = useState("overview");
  const [view, setViewState] = useState({ x: 0, y: 0 });
  const [anim, setAnim] = useState(false);
  const [layers, setLayers] = useState({ ov: { opacity: 1 }, near: null });
  const cur = useRef({
    groupBy: target.groupBy,
    colored: target.colored,
    mode: "overview",
    view: { x: 0, y: 0 },
    key: null,
  });
  const token = useRef(0);

  const setView = useCallback(
    (v) =>
      setViewState((p) => {
        const n = typeof v === "function" ? v(p) : v;
        cur.current.view = n;
        return n;
      }),
    [],
  );

  useLayoutEffect(() => {
    const el = wrap.current;
    const measure = () => {
      const W = el.clientWidth,
        H = el.clientHeight;
      if (W && H)
        setStage((s) =>
          s && s.W === W && s.H === H
            ? s
            : { W, H, S: nearS(W), side: sideFor(W) },
        );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const plans = useMemo(() => new Map(), [B, stage]); // eslint-disable-line react-hooks/exhaustive-deps
  const planFor = useCallback(
    (g) => {
      if (!plans.has(g)) {
        const seq = makeSeq(B, g);
        plans.set(g, {
          seq,
          L: fitOverview(seq, stage.W - 2 * stage.side, stage.H - OV.bottom),
        });
      }
      return plans.get(g);
    },
    [plans, B, stage],
  );
  const plan = stage && B.length ? planFor(shown.groupBy) : null;

  const viewFor = useCallback(
    (t, g) => {
      const { seq, L } = planFor(g);
      let ux, rowf;
      if (t.focusId != null) {
        const i = seq.findIndex((it) => !it.divider && it.b.id === t.focusId);
        if (i < 0) return clampView({ x: 0, y: 0 }, L, stage);
        ux = L.pos[i].x + 0.5;
        rowf = L.pos[i].row + DIN / 2 / (DIN + ROWGAP);
      } else {
        ux = t.point.ux;
        rowf = t.point.rowf;
      }
      // Ziel mittig im freien Bereich; höchstens 60 % (links) bzw. 75 % (unten) aussparen
      const rh = rowPx(stage.S);
      const cx = t.avoidLeft
        ? (Math.min(t.avoidLeft, stage.W * 0.6) + stage.W) / 2
        : stage.W * (t.fx ?? 0.5);
      const cy = (stage.H - Math.min(t.avoidBottom ?? 0, stage.H * 0.75)) / 2;
      return clampView(
        { x: NEAR.pad + ux * stage.S - cx, y: NEAR.top + rowf * rh - cy },
        L,
        stage,
      );
    },
    [planFor, stage],
  );

  // Zoom-Transformation des Übersichts-Canvas auf den Ausschnitt `v` der Nahansicht (exakt deckungsgleich)
  // part < 1: nur ein Teil der Vergrößerung (k^part), Bildmitte bleibt deckungsgleich
  const zoomT = useCallback(
    (v, g, part = 1) => {
      const k = stage.S / planFor(g).L.s;
      const tx = NEAR.pad - v.x - k * stage.side,
        ty = NEAR.top - k * OV.top - v.y;
      if (part >= 1) return `translate(${tx}px, ${ty}px) scale(${k})`;
      const kp = k ** part,
        px = (stage.W / 2 - tx) / k,
        py = (stage.H / 2 - ty) / k;
      return `translate(${stage.W / 2 - kp * px}px, ${stage.H / 2 - kp * py}px) scale(${kp})`;
    },
    [planFor, stage],
  );

  const ready = !!plan;
  const tKey = JSON.stringify(target);
  useEffect(() => {
    if (!ready) return;
    const tok = ++token.current;
    const alive = () => token.current === tok;
    const t = JSON.parse(tKey);
    const c = cur.current;
    const focusKey =
      t.mode === "near"
        ? JSON.stringify([t.groupBy, t.focusId, t.point, t.fx, t.nonce])
        : null;
    (async () => {
      setLayers(
        c.mode === "near"
          ? { ov: { opacity: 0 }, near: { opacity: 1 } }
          : { ov: { opacity: 1 }, near: null },
      );
      if (c.mode === "near" && t.mode === "near" && c.key === focusKey) return;
      // innerhalb der Nahansicht zum nächsten Ziel gleiten (gleiche Ordnung, t.pan === 'glide'), ohne Herauszoomen
      if (
        c.mode === "near" &&
        t.mode === "near" &&
        t.pan === "glide" &&
        t.groupBy === c.groupBy
      ) {
        const a = c.view,
          b = viewFor(t, t.groupBy);
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const D = dur(Math.min(1800, 500 + dist * 0.12));
        setAnim(false);
        const t0 = performance.now();
        await new Promise((done) => {
          const tick = (now) => {
            if (!alive()) return done();
            const u = Math.min(1, (now - t0) / D),
              e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
            setView({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e });
            if (u < 1) requestAnimationFrame(tick);
            else done();
          };
          requestAnimationFrame(tick);
        });
        if (alive()) c.key = focusKey;
        return;
      }
      // innerhalb der Nahansicht springen (gleiche Ordnung, t.pan): kurz ausblenden statt Zoom
      if (
        c.mode === "near" &&
        t.mode === "near" &&
        t.pan &&
        t.groupBy === c.groupBy
      ) {
        setLayers({
          ov: { opacity: 0 },
          near: { opacity: 0, transition: "opacity 160ms ease" },
        });
        await sleep(dur(170));
        if (!alive()) return;
        setAnim(false);
        setView(viewFor(t, t.groupBy));
        c.key = focusKey;
        setLayers({
          ov: { opacity: 0 },
          near: { opacity: 1, transition: "opacity 200ms ease" },
        });
        return;
      }
      if (c.mode === "near") {
        // herauszoomen, leicht: die Übersicht setzt nur leicht vergrößert an und blendet auf, die Nahansicht weicht zurück
        const z = zoomT(c.view, c.groupBy, 0.3);
        setLayers({
          ov: { opacity: 0, transform: z },
          near: { opacity: 1, transform: "none", transformOrigin: "50% 50%" },
        });
        await frames();
        if (!alive()) return;
        setLayers({
          ov: {
            opacity: 1,
            transform: "none",
            transition: `transform ${OUT_MS}ms cubic-bezier(.2,.7,.2,1), opacity 380ms ease`,
          },
          near: {
            opacity: 0,
            transform: "scale(.94)",
            transformOrigin: "50% 50%",
            transition:
              "opacity 300ms ease, transform 500ms cubic-bezier(.2,.7,.2,1)",
          },
        });
        await sleep(OUT_MS + 30);
        if (!alive()) return;
        c.mode = "overview";
        c.key = null;
        setMode("overview");
        setLayers({ ov: { opacity: 1 }, near: null });
      }
      if (t.groupBy !== c.groupBy || t.colored !== c.colored) {
        c.groupBy = t.groupBy;
        c.colored = t.colored;
        setShown({ groupBy: t.groupBy, colored: t.colored });
        await sleep(t.mode === "near" ? dur(TWEEN_MS + 150) : 0);
        if (!alive()) return;
      }
      if (t.mode === "near") {
        const v = viewFor(t, t.groupBy);
        setAnim(false);
        setView(v);
        const z = zoomT(v, t.groupBy);
        setLayers({
          ov: { opacity: 1, transform: "none" },
          near: { opacity: 0 },
        });
        await frames();
        if (!alive()) return;
        setLayers({
          ov: {
            opacity: 0,
            transform: z,
            transition: `transform ${ZOOM_MS}ms ${EASE}, opacity 260ms ease ${ZOOM_MS - 300}ms`,
          },
          near: {
            opacity: 1,
            transition: `opacity 260ms ease ${ZOOM_MS - 300}ms`,
          },
        });
        await sleep(ZOOM_MS + 30);
        if (!alive()) return;
        c.mode = "near";
        c.key = focusKey;
        setMode("near");
        setLayers({ ov: { opacity: 0 }, near: { opacity: 1 } });
      }
    })();
  }, [tKey, ready, zoomT, viewFor, setView]);

  return (
    <div ref={wrap} className={`shelf-stage ${className}`}>
      {plan && (
        <>
          <DuotoneDefs colors={colors} />
          <div
            className="layer ov-layer"
            style={{
              ...layers.ov,
              pointerEvents:
                mode === "overview" && !layers.near ? undefined : "none",
            }}
          >
            <Overview
              seq={plan.seq}
              L={plan.L}
              colors={colors}
              colored={shown.colored}
              dim={dim}
              stage={stage}
              interactive={interactive && mode === "overview"}
              onPick={onPick}
            />
          </div>
          {layers.near && (
            <div className="layer near-layer" style={layers.near}>
              <Near
                seq={plan.seq}
                L={plan.L}
                colors={colors}
                dim={dim}
                stage={stage}
                view={view}
                setView={setView}
                anim={anim}
                setAnim={setAnim}
                hitId={hitId}
                openId={openId}
                interactive={interactive && mode === "near"}
                clickIds={mode === "near" ? clickIds : null}
                onOpen={onOpen}
                onOverview={onOverview}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
