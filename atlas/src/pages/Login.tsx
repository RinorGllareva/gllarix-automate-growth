import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthContext";
import { data } from "@/data";
import { Icon, ICONS } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/shell/TopBar";
import { CountUp, rv } from "@/lib/motion";
import { homePathFor } from "@/lib/nav";
import { safeNext } from "@/lib/safeNext";

const ERRORS = {
  invalid: "Email or password is wrong.",
  paused: "Your access is paused. Ask an admin.",
  rate_limited: "Too many attempts, try again in 15 minutes.",
  missing: "Enter your work email and password.",
} as const;

/** A glimpse of the app behind the form: the queue hero and two stat cards, floating in the glow. */
const Preview = () => (
  <div aria-hidden="true" className="pointer-events-none relative mt-6 hidden h-[236px] max-w-[580px] select-none lg:block">
    <div className="hero-card rv absolute left-0 top-0 w-[340px] px-6 py-5" style={rv(4)}>
      <div className="flex items-center gap-2.5 text-[12.5px] text-text-3">
        <span className="h-px w-7 bg-dim" />
        Queue for today
      </div>
      <div className="mt-2 font-display text-[64px] font-medium leading-[0.9] tracking-[-0.045em]">
        <CountUp value={34} />
        <span className="text-dim"> of </span>80
      </div>
      <div className="track mt-4 h-2">
        <div className="fill" style={{ width: "42%", background: "var(--accent)" }} />
      </div>
    </div>
    <div className="card rv absolute left-[364px] top-[18px] w-[190px] p-[18px]" style={rv(5)}>
      <div className="text-[12px] text-text-3">
        <span className="text-dim">03</span> Meetings booked
      </div>
      <div className="my-1 font-display text-[34px] font-medium leading-none tracking-[-0.03em] text-blue">
        <CountUp value={6} />
      </div>
      <span className="chip bg-lime/15 text-lime">on target</span>
    </div>
    <div className="card rv absolute left-[120px] top-[168px] flex w-[300px] items-center gap-3 rounded-[20px] p-3.5" style={rv(6)}>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-peach/20 text-[12.5px] font-bold text-peach-2">2</span>
      <span className="text-[13px] text-text-2">inbound requests waiting for a reply</span>
    </div>
  </div>
);

const Login = () => {
  const { user, loading, signIn, sendMagicLink } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<keyof typeof ERRORS | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="min-h-screen" />;
  if (user) return <Navigate to={next ?? homePathFor(user.role)} replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setInfo(null);
    if (!email.trim() || !password) {
      setError("missing");
      return;
    }
    setBusy(true);
    const result = await signIn(email, password);
    setBusy(false);
    if (result.ok) navigate(next ?? homePathFor(result.user.role), { replace: true });
    else setError(result.error);
  };

  const onMagicLink = async () => {
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("missing");
      return;
    }
    setBusy(true);
    await sendMagicLink(email);
    setBusy(false);
    // Same message whether or not the account exists.
    setInfo("Check your inbox for a sign-in link.");
  };

  return (
    <div className="relative min-h-screen overflow-hidden text-text">
      <div className="relative mx-auto flex min-h-screen max-w-[1320px] flex-col px-5 py-6 sm:px-10 lg:px-14 lg:py-10">
        <div className="rv flex items-center justify-between" style={rv(0)}>
          <div className="group flex items-center gap-3">
            <span
              className="grid h-[42px] w-[42px] place-items-center rounded-[13px] text-[#141311] transition-transform duration-500 ease-spring group-hover:-rotate-12 group-hover:scale-105"
              style={{ background: "#C9F26B" }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5zM8.5 15.5L12 8l3.5 7.5" />
              </svg>
            </span>
            <span className="flex flex-col">
              <span className="font-display text-[18px] font-semibold leading-[1.1] tracking-[0.12em]">ATLAS</span>
              <span className="text-[11.5px] text-text-3">by Gllarix</span>
            </span>
          </div>
          <ThemeToggle />
        </div>

        <div className="my-auto grid items-center gap-10 py-10 lg:grid-cols-[1fr_440px] lg:gap-16">
          <div className="flex flex-col gap-5">
            <div className="rv flex items-center gap-2.5 text-[13px] text-text-3" style={rv(1)}>
              <span className="h-px w-7 bg-dim" />
              <span>Sales operations · Arcadian × Gllarix</span>
            </div>
            <h1 className="rv m-0 text-[52px] font-medium leading-[0.95] tracking-[-0.045em] sm:text-[72px] xl:text-[92px]" style={rv(2)}>
              Every lead.
              <br />
              <span className="text-lime">On the dot.</span>
            </h1>
            <p className="rv m-0 max-w-[460px] text-[16px] leading-relaxed text-text-2" style={rv(3)}>
              Your queue, your calls and every deal in one place, ready before your shift starts.
            </p>
            <Preview />
          </div>

          <form
            aria-label="Sign in"
            noValidate
            onSubmit={onSubmit}
            className="rv flex flex-col gap-4 rounded-3xl border border-line p-7 sm:p-8"
            style={{ ...rv(2), background: "var(--sidebar-gradient)", boxShadow: "var(--pop-shadow)" }}
          >
            <div className="mb-1 flex flex-col gap-1">
              <h2 className="m-0 text-[28px] leading-tight">Sign in</h2>
              <span className="text-[13.5px] text-text-3">Use your work email.</span>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Work email</span>
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value.toLowerCase())}
                className="input h-12 text-[15px]"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Password</span>
              <span className="relative flex">
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input h-12 pr-12 text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-1 my-auto grid h-10 w-10 place-items-center rounded-full text-text-3 transition-colors hover:bg-glass-2 hover:text-text"
                >
                  <Icon d={showPassword ? ICONS.eyeOff : ICONS.eye} />
                </button>
              </span>
            </label>

            {error ? (
              <p role="alert" className="fade-up m-0 rounded-[14px] bg-peach/15 px-3.5 py-2.5 text-[13px] text-peach-2">
                {ERRORS[error]}
              </p>
            ) : null}
            {info ? (
              <p role="status" className="fade-up m-0 rounded-[14px] bg-lime/15 px-3.5 py-2.5 text-[13px] text-lime">
                {info}
              </p>
            ) : null}

            <button type="submit" disabled={busy} className="btn-primary mt-1 h-[52px] text-[15px]">
              <span>Sign in</span>
              <span aria-hidden="true">→</span>
            </button>
            <button type="button" disabled={busy} onClick={onMagicLink} className="btn-outline">
              Email me a magic link
            </button>
            <span className="text-center text-[12.5px] text-text-3">Access is by invite. Ask an admin to add you.</span>
            {data.kind === "demo" ? (
              <span className="rounded-[14px] bg-glass px-3.5 py-3 text-[12px] leading-relaxed text-text-3">
                Demo mode: fake data in this browser only. Demo accounts are listed in <span className="font-mono">atlas/README.md</span>.
              </span>
            ) : null}
          </form>
        </div>
      </div>
    </div>
  );
};

export default Login;
