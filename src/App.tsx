import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Suspense, lazy, useEffect } from "react";
import { IntroProvider } from "@/contexts/IntroContext";
import { BOOKING_URL } from "@/site/booking";

const queryClient = new QueryClient();

const Index = lazy(() => import("./pages/Index"));
const About = lazy(() => import("./pages/About"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const NotFound = lazy(() => import("./pages/NotFound"));

// While a page's code loads: the design's background, so its own loader is the first thing anyone sees.
const RouteFallback = () => <div style={{ minHeight: "100vh", background: "#030407" }} aria-hidden="true" />;

// Scroll to top component
const ScrollToTop = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }

    const scrollToHash = () => {
      const target = document.getElementById(hash.slice(1));

      if (!target) {
        return false;
      }

      target.scrollIntoView({ behavior: "smooth", block: "start" });
      return true;
    };

    if (scrollToHash()) {
      return;
    }

    const observer = new MutationObserver(() => {
      if (scrollToHash()) {
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const timeout = window.setTimeout(() => observer.disconnect(), 8000);

    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [pathname, hash]);

  return null;
};

const CanonicalizeUrl = () => {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!search) {
      return;
    }

    navigate({ pathname, hash }, { replace: true });
  }, [hash, navigate, pathname, search]);

  return null;
};

/** Keep the #section when redirecting a design file URL (e.g. /Main.dc.html#contact → /#contact). */
const HashRedirect = ({ to }: { to: string }) => {
  const { hash } = useLocation();
  return <Navigate to={`${to}${hash}`} replace />;
};

/** Leave the site for an external page (replacing this history entry, so Back returns to where you were). */
const ExternalRedirect = ({ to }: { to: string }) => {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <RouteFallback />;
};

const RoutedExperience = () => {
  // The landing page brings its own loader, so the old glass intro no longer runs.
  return (
    <IntroProvider value="done">
      <CanonicalizeUrl />
      <ScrollToTop />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/about" element={<About />} />
          {/* Booking happens on the live scheduler; old /book-meeting links go straight there. */}
          <Route path="/book-meeting" element={<ExternalRedirect to={BOOKING_URL} />} />
          {/* The old Contact and Demo pages are sections of the new landing page. */}
          <Route path="/contact" element={<Navigate to="/#contact" replace />} />
          <Route path="/demo" element={<Navigate to="/#demo" replace />} />
          {/* The design links its screens by file name; those URLs land on the right page too. */}
          <Route path="/Main.dc.html" element={<HashRedirect to="/" />} />
          <Route path="/About.dc.html" element={<HashRedirect to="/about" />} />
          <Route path="/Book.dc.html" element={<ExternalRedirect to={BOOKING_URL} />} />
          {/* Older Tailwind pages: their CSS reset is scoped to `.twl` (src/legacy-preflight.css). */}
          <Route path="/privacy" element={<div className="twl tw-page"><Privacy /></div>} />
          <Route path="/terms" element={<div className="twl tw-page"><Terms /></div>} />
          <Route path="*" element={<div className="twl tw-page"><NotFound /></div>} />
        </Routes>
      </Suspense>

    </IntroProvider>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      {/* Tailwind UI only styles inside `.twl` (tailwind.config.ts). */}
      <div className="twl">
        <Toaster />
        <Sonner />
      </div>

      <BrowserRouter
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <RoutedExperience />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
