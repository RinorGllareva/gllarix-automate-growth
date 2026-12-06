import { useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { BOOKING_URL, bookingHref } from "./booking";
import { makeDcPage, type DcModule, type RenderContext } from "./dc";

/** The design's screens and the site routes they live at. */
const SCREENS: Record<string, string> = {
  "Main.dc.html": "/",
  "About.dc.html": "/about",
  "Book.dc.html": "/book-meeting",
};

/**
 * "About.dc.html" → "/about", "Main.dc.html#contact" → "/#contact"; site paths ("/privacy") route in-app too.
 * Anything else stays a normal link.
 */
const routeFor = (href: string): string | null => {
  if (/^\/(?!\/)[^.]*$/.test(href)) return href;
  const [file, hash] = href.replace(/^\.?\//, "").split("#");
  const path = SCREENS[file];
  if (path === undefined) return null;
  return hash ? `${path}#${hash}` : path;
};

/** One design screen as a routed page. */
const DcScreen = ({ mod }: { mod: DcModule }) => {
  const navigate = useNavigate();
  const nav = useRef(navigate);
  nav.current = navigate;
  const Page = useMemo(() => {
    const ctx: RenderContext = { rewrite: bookingHref, route: routeFor, navigate: (to) => nav.current(to) };
    return makeDcPage(mod, ctx);
  }, [mod]);
  // The logic's own booking actions (e.g. the chat nudge) read this prop.
  return <Page bookingUrl={BOOKING_URL} />;
};

export default DcScreen;
