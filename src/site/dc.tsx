import { Component, createElement, Fragment, type CSSProperties, type ReactNode } from "react";

/**
 * A small runtime for Design Component files (the format the site's design mockups are authored in), so the site
 * renders the approved design itself instead of a hand copy. It follows the format's rules:
 *   {{ path }}                 dotted lookup (or a literal) into renderVals() and the loop scope; never an expression
 *   attr="{{ path }}"          the raw value (function, ref, number…); attr="a {{p}} b" an interpolated string
 *   onClick="{{ fn }}"         events; ref="{{ fn }}" refs; class/for → className/htmlFor
 *   <sc-if value="{{ c }}">    rendered when c is truthy
 *   <sc-for list as>           repeats with the item and {{ $index }} in scope
 * The page's logic (`class Component extends DCLogic`) is a React class component whose render() is this template.
 */

type Scope = Record<string, unknown>;
type Node = ChildNode;

const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
const WHOLE_HOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;

const resolve = (path: string, scope: Scope): unknown => {
  const p = path.trim();
  if (p === "true") return true;
  if (p === "false") return false;
  if (p === "null") return null;
  if (p === "undefined") return undefined;
  if (/^-?\d+(\.\d+)?$/.test(p)) return Number(p);
  if (/^(['"]).*\1$/.test(p)) return p.slice(1, -1);
  let cur: unknown = scope;
  for (const key of p.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
};

const interpolate = (text: string, scope: Scope) =>
  text.replace(HOLE, (_, path: string) => {
    const v = resolve(path, scope);
    return v === null || v === undefined || v === false ? "" : String(v);
  });

const attrValue = (raw: string, scope: Scope): unknown => {
  const whole = raw.match(WHOLE_HOLE);
  if (whole) return resolve(whole[1], scope);
  return raw.includes("{{") ? interpolate(raw, scope) : raw;
};

/* ------------------------------------------------------------------ attributes */

const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

const ATTR: Record<string, string> = {
  class: "className",
  for: "htmlFor",
  tabindex: "tabIndex",
  readonly: "readOnly",
  maxlength: "maxLength",
  minlength: "minLength",
  autocomplete: "autoComplete",
  autofocus: "autoFocus",
  colspan: "colSpan",
  rowspan: "rowSpan",
  contenteditable: "contentEditable",
  crossorigin: "crossOrigin",
  srcset: "srcSet",
  enctype: "encType",
  novalidate: "noValidate",
  spellcheck: "spellCheck",
  inputmode: "inputMode",
  enterkeyhint: "enterKeyHint",
  playsinline: "playsInline",
  autoplay: "autoPlay",
  referrerpolicy: "referrerPolicy",
  datetime: "dateTime",
  allowfullscreen: "allowFullScreen",
  frameborder: "frameBorder",
  "accept-charset": "acceptCharset",
  "http-equiv": "httpEquiv",
  "xlink:href": "xlinkHref",
  "xml:space": "xmlSpace",
  "xmlns:xlink": "xmlnsXlink",
  fetchpriority: "fetchPriority",
};

const BOOLEAN = new Set(["disabled", "hidden", "required", "checked", "selected", "multiple", "open", "muted", "loop", "autoplay", "playsinline", "readonly", "novalidate", "autofocus", "allowfullscreen", "inert", "defer", "async", "reversed"]);

// The HTML parser lowercases attribute names, so map event attributes back to React's camelCase.
const EVENTS = [
  "Click", "DoubleClick", "ContextMenu", "MouseDown", "MouseUp", "MouseEnter", "MouseLeave", "MouseMove", "MouseOver", "MouseOut",
  "PointerDown", "PointerUp", "PointerMove", "PointerEnter", "PointerLeave", "PointerOver", "PointerOut", "PointerCancel",
  "TouchStart", "TouchEnd", "TouchMove", "TouchCancel", "KeyDown", "KeyUp", "KeyPress", "Focus", "Blur", "Change", "Input",
  "Submit", "Reset", "Invalid", "Scroll", "Wheel", "Load", "Error", "AnimationEnd", "AnimationStart", "TransitionEnd",
  "DragStart", "Drag", "DragEnd", "DragEnter", "DragLeave", "DragOver", "Drop", "Copy", "Cut", "Paste", "Play", "Pause",
  "Ended", "TimeUpdate", "LoadedData", "LoadedMetadata", "CanPlay", "Toggle", "Select", "CompositionStart", "CompositionEnd",
];
const EVENT_NAME: Record<string, string> = Object.fromEntries(EVENTS.map((e) => [`on${e.toLowerCase()}`, `on${e}`]));

/** "a: b; c: url(x;y)" → { a: "b", c: "url(x;y)" }, splitting only on top-level semicolons. */
const parseStyle = (css: string): CSSProperties => {
  const out: Record<string, string> = {};
  let depth = 0;
  let quote = "";
  let start = 0;
  const take = (decl: string) => {
    const i = decl.indexOf(":");
    if (i < 0) return;
    const prop = decl.slice(0, i).trim();
    const value = decl.slice(i + 1).trim();
    if (!prop || !value) return;
    const key = prop.startsWith("--") ? prop : camel(prop.startsWith("-") ? prop.slice(1).replace(/^ms-/, "ms-") : prop).replace(/^(webkit|moz)/, (m) => m[0].toUpperCase() + m.slice(1));
    out[key] = value;
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === quote && css[i - 1] !== "\\") quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) {
      take(css.slice(start, i));
      start = i + 1;
    }
  }
  take(css.slice(start));
  return out as CSSProperties;
};

const FORM_FIELDS = new Set(["input", "textarea", "select"]);

const propsOf = (el: Element, scope: Scope, key: string | number, ctx: RenderContext): Record<string, unknown> => {
  const props: Record<string, unknown> = { key };
  const tag = el.localName;
  for (const { name, value } of Array.from(el.attributes)) {
    if (name.startsWith("hint-")) continue;
    if (name === "ref") {
      props.ref = attrValue(value, scope);
      continue;
    }
    if (name === "style") {
      props.style = parseStyle(String(attrValue(value, scope) ?? ""));
      continue;
    }
    let v = attrValue(value, scope);
    if (EVENT_NAME[name]) {
      if (typeof v === "function") props[EVENT_NAME[name]] = v;
      continue;
    }
    if (value === "" && BOOLEAN.has(name)) v = true;
    let prop = ATTR[name] ?? name;
    if (!ATTR[name] && name.includes("-") && !name.startsWith("data-") && !name.startsWith("aria-")) prop = camel(name);
    props[prop] = v;
  }
  // Links the site sends elsewhere than the design does (e.g. booking → the live scheduler).
  if (tag === "a" && typeof props.href === "string") {
    const target = ctx.rewrite?.(props.href);
    if (target) props.href = target;
  }
  // Links to other screens: keep the design's href (its page-transition logic looks for it) and route in-app.
  if (tag === "a" && typeof props.href === "string") {
    const route = ctx.route(props.href);
    if (route) {
      const own = props.onClick as ((e: MouseEvent) => void) | undefined;
      props.onClick = (e: MouseEvent) => {
        own?.(e);
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        ctx.navigate(route);
      };
    }
  }
  // An uncontrolled field: the design sets a starting value without a change handler.
  if (FORM_FIELDS.has(tag) && !props.onChange && !props.onInput) {
    if ("value" in props) {
      props.defaultValue = props.value;
      delete props.value;
    }
    if ("checked" in props) {
      props.defaultChecked = props.checked;
      delete props.checked;
    }
  }
  return props;
};

/* ------------------------------------------------------------------ tree */

export interface RenderContext {
  /** A different destination for a link, or null to keep the design's. */
  rewrite?: (href: string) => string | null;
  route: (href: string) => string | null;
  navigate: (to: string) => void;
}

const NO_TEXT = new Set(["table", "thead", "tbody", "tfoot", "tr", "colgroup", "select", "optgroup"]);

const renderChildren = (parent: Node, scope: Scope, ctx: RenderContext): ReactNode[] => {
  const out: ReactNode[] = [];
  const skipBlank = parent instanceof Element && NO_TEXT.has(parent.localName);
  parent.childNodes.forEach((child, i) => {
    const r = renderNode(child, scope, i, ctx, skipBlank);
    if (r !== null) out.push(r);
  });
  return out;
};

const renderNode = (node: Node, scope: Scope, key: number, ctx: RenderContext, skipBlank = false): ReactNode => {
  if (node.nodeType === 3) {
    const text = node.textContent ?? "";
    if (skipBlank && !text.trim()) return null;
    return text.includes("{{") ? interpolate(text, scope) : text;
  }
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const tag = el.localName;

  // sc-if / sc-for add no element of their own: keyed fragments.
  if (tag === "sc-if") {
    if (!attrValue(el.getAttribute("value") ?? "", scope)) return null;
    return createElement(Fragment, { key }, ...renderChildren(el, scope, ctx));
  }
  if (tag === "sc-for") {
    const list = attrValue(el.getAttribute("list") ?? "", scope);
    const as = el.getAttribute("as") || "item";
    if (!Array.isArray(list)) return null;
    return createElement(
      Fragment,
      { key },
      ...list.map((item, index) => createElement(Fragment, { key: index }, ...renderChildren(el, { ...scope, [as]: item, $index: index }, ctx))),
    );
  }
  if (tag === "script") return null;

  const props = propsOf(el, scope, key, ctx);
  if (tag === "style") return createElement("style", { ...props, dangerouslySetInnerHTML: { __html: el.textContent ?? "" } });
  if (tag === "textarea") {
    const text = interpolate(el.textContent ?? "", scope);
    if (!("defaultValue" in props) && !("value" in props) && text) props.defaultValue = text;
    return createElement("textarea", props);
  }
  if (tag === "template") return null;
  return createElement(tag, props, ...renderChildren(el, scope, ctx));
};

/* ------------------------------------------------------------------ page */

export interface DcModule {
  markup: string;
  createLogic: (base: typeof Component) => typeof Component;
}

interface Parsed {
  helmet: Element | null;
  body: Element;
}

const cache = new WeakMap<DcModule, Parsed>();
const parse = (mod: DcModule): Parsed => {
  let p = cache.get(mod);
  if (!p) {
    const doc = new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${mod.markup}</body></html>`, "text/html");
    const helmet = doc.body.querySelector(":scope > helmet");
    if (helmet) helmet.remove();
    p = { helmet, body: doc.body };
    cache.set(mod, p);
  }
  return p;
};

/** Build a React component class for one design screen. */
export const makeDcPage = (mod: DcModule, ctx: RenderContext) => {
  const parsed = parse(mod);
  class DCLogic extends Component<Record<string, unknown>, Record<string, unknown>> {
    renderVals(): Scope {
      return {};
    }
    render() {
      const scope = this.renderVals();
      const helmet = parsed.helmet ? renderChildren(parsed.helmet, scope, ctx) : [];
      return createElement(
        "div",
        { className: "dc-page", style: { display: "contents" } },
        createElement(Fragment, { key: "helmet" }, ...helmet),
        createElement(Fragment, { key: "page" }, ...renderChildren(parsed.body, scope, ctx)),
      );
    }
  }
  return mod.createLogic(DCLogic as unknown as typeof Component);
};
