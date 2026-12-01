import { CustomerFeatures } from "./customer-features";
import React, { useEffect, useState, useCallback, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Check,
  Plus,
  Car,
  CalendarDays,
  Clock3,
  Gift,
  UserRound,
  LayoutDashboard,
  ListOrdered,
  Settings2,
  LogOut,
  Bell,
  Search,
  SlidersHorizontal,
  ChevronRight,
  Sparkles,
  Droplets,
  ShieldCheck,
  CreditCard,
  MapPin,
  Menu,
  X,
  CheckCircle2,
  Star,
  Download,
  Users,
  BarChart3,
  Waves,
  WifiOff,
  RefreshCw,
} from "lucide-react";
import "./style.css";
type Item = Record<string, any>;
const money = (n: number) =>
  new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(n / 100);
const day = (v: any = Date.now()) =>
  new Date(+new Date(v) + 7200000).toISOString().slice(0, 10);
const dateLabel = (v: any) =>
  new Date(v).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  });
const timeLabel = (v: any) =>
  new Date(v).toLocaleTimeString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  });
const progress = [
  "Booked",
  "Checked in",
  "Washing",
  "Quality check",
  "Ready",
  "Completed",
];
async function api(path: string, body?: any) {
  if (body !== undefined && !navigator.onLine)
    throw new Error("You’re offline. Reconnect before confirming.");
  const response = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => {
    throw new Error(
      "The service is temporarily unavailable. Please try again shortly.",
    );
  });
  if (!response.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
function continueToCheckout(checkout: Item) {
  if (checkout.fields && checkout.url) {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = checkout.url;
    form.style.display = "none";
    for (const [name, value] of Object.entries(checkout.fields)) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = String(value);
      form.append(input);
    }
    document.body.append(form);
    form.submit();
    return;
  }
  if (checkout.url) window.location.assign(checkout.url);
}
function Badge({
  children,
  type = "",
}: {
  children: ReactNode;
  type?: string;
}) {
  return <span className={"badge " + type}>{children}</span>;
}
function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <Waves size={38} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
function BrandLogo({ alt = "Eastfield Auto Wash" }: { alt?: string }) {
  return (
    <picture className="theme-logo">
      <img className="logo-light" src="/eastfield-logo-light.png" alt={alt} />
      <img className="logo-dark" src="/eastfield-logo-dark.png" alt={alt} />
    </picture>
  );
}
function ThemeControl() {
  const [mode, setMode] = useState(
    () => localStorage.getItem("eastfield-theme") || "system",
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        mode === "system" ? (media.matches ? "dark" : "light") : mode;
    };
    apply();
    localStorage.setItem("eastfield-theme", mode);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [mode]);
  return (
    <label className="theme-control">
      Appearance{" "}
      <select
        aria-label="Appearance"
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      >
        <option value="system">Use device setting</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
function App() {
  const [catalog, setCatalog] = useState<Item | null>(null),
    [data, setData] = useState<Item | null>(null),
    [page, setPage] = useState("home"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [dialog, setDialog] = useState<{
      title: string;
      content: ReactNode;
    } | null>(null),
    [mobile, setMobile] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine),
    [auth, setAuth] = useState(() =>
      window.location.hash.startsWith("#reset="),
    ),
    [selected, setSelected] = useState("signature"),
    [reschedule, setReschedule] = useState<Item | null>(null);
  useEffect(() => {
    const openRecovery = () => {
      if (window.location.hash.startsWith("#reset=")) setAuth(true);
    };
    window.addEventListener("hashchange", openRecovery);
    return () => window.removeEventListener("hashchange", openRecovery);
  }, []);
  const refresh = useCallback(async () => {
    const c = await api("/catalog");
    setCatalog(c);
    if (c.user) setData(await api("/state"));
    else setData(null);
  }, []);
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    const on = () => setOffline(false),
      off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [refresh]);
  useEffect(() => {
    if (!catalog?.user) return;
    const timer = setInterval(() => {
      if (!document.hidden && !offline)
        api("/state")
          .then(setData)
          .catch(() => {});
    }, 12000);
    return () => clearInterval(timer);
  }, [catalog?.user?.id, offline]);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(""), 5000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  useEffect(() => {
    if (!dialog && !auth) return;
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDialog(null);
        setAuth(false);
      }
      if (e.key === "Tab") {
        const list = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".modal button:not(:disabled),.modal input,.modal select,.modal textarea,.modal a",
          ),
        ).filter((x) => x.offsetParent !== null);
        const first = list[0],
          last = list.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const old = document.activeElement as HTMLElement;
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(".modal input,.modal button")
        ?.focus(),
    );
    document.addEventListener("keydown", listener);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener("keydown", listener);
      old?.focus();
    };
  }, [dialog, auth]);
  const run = async (
    fn: () => Promise<any>,
    success = "Saved successfully",
  ) => {
    if (offline) {
      setError("You’re offline. Reconnect to save or confirm a booking.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await fn();
      await refresh();
      if (success) setToast(success);
      return result;
    } catch (e: any) {
      setError(e.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  const user = catalog?.user,
    role = user?.role || "customer",
    admin = role === "admin",
    staff = role === "staff";
  const navigate = (p: string) => {
    setPage(p);
    setMobile(false);
    setError("");
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const book = (id = "signature") => {
    setSelected(id);
    setReschedule(null);
    navigate("book");
  };
  const repeatBooking = async (b: Item) => {
    try {
      const previous = await api("/booking?id=" + encodeURIComponent(b.id));
      const service = catalog?.services.find(
        (s: Item) => s.id === b.service_id && s.active,
      );
      if (!service)
        throw new Error(
          "This service is no longer available. Please choose another wash.",
        );
      sessionStorage.setItem(
        "eastfield-draft",
        JSON.stringify({
          vehicleId: b.vehicle_id,
          category:
            data?.vehicles?.find((v: Item) => v.id === b.vehicle_id)
              ?.category || "standard",
          extras: previous.items
            .filter((i: Item) =>
              catalog?.services.some(
                (s: Item) => s.id === i.service_id && s.extra && s.active,
              ),
            )
            .map((i: Item) => i.service_id),
          repeat: true,
        }),
      );
      book(b.service_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to repeat booking");
    }
  };
  const switchRole = async (r: string) => {
    setData(null);
    sessionStorage.removeItem("eastfield-draft");
    await run(() => api("/auth/demo", { role: r }), "Demo role changed");
    navigate(r === "customer" ? "home" : r === "staff" ? "queue" : "dashboard");
  };
  const logout = async () => {
    await run(() => api("/auth/logout", {}), "Signed out");
    sessionStorage.removeItem("eastfield-draft");
    setData(null);
    navigate("home");
  };
  const confirm = (
    title: string,
    description: string,
    fn: () => Promise<any>,
  ) =>
    setDialog({
      title,
      content: (
        <>
          <p>{description}</p>
          <div className="button-row">
            <button className="secondary" onClick={() => setDialog(null)}>
              Keep as is
            </button>
            <button
              onClick={async () => {
                setDialog(null);
                await run(fn);
              }}
            >
              Confirm
            </button>
          </div>
        </>
      ),
    });
  const update = (b: Item, action: string, extra: Item = {}) =>
    run(
      () => api("/booking/action", { id: b.id, action, ...extra }),
      "Booking updated",
    );
  const details = async (b: Item) => {
    try {
      const full = await api("/booking?id=" + encodeURIComponent(b.id));
      setDialog({
        title: full.reference,
        content: (
          <>
            <Badge type={full.payment_status === "paid" ? "green" : ""}>
              {full.payment_status
                ? full.payment_status === "paid"
                  ? "Paid"
                  : "Payment: " + full.payment_status
                : full.status}
            </Badge>
            <h3>{full.service_name}</h3>
            <p>{full.vehicle_label}</p>
            <p>
              {dateLabel(full.start_at)} · {timeLabel(full.start_at)} SAST
            </p>
            <div className="timeline">
              {progress.map((s, i) => (
                <div
                  className={progress.indexOf(full.status) >= i ? "done" : ""}
                  key={s}
                >
                  <span>
                    {progress.indexOf(full.status) >= i ? (
                      <Check size={13} />
                    ) : (
                      i + 1
                    )}
                  </span>
                  {s}
                </div>
              ))}
            </div>
            {full.items.length > 0 && (
              <div className="receipt">
                {full.items.map((item: Item) => (
                  <div key={item.id}>
                    <span>{item.name}</span>
                    <b>{money(item.price)}</b>
                  </div>
                ))}
                <div>
                  <b>Total</b>
                  <b>{money(full.total)}</b>
                </div>
              </div>
            )}
            <p className="muted small">
              Progress reflects staff updates. Ready times are estimates.{" "}
              {catalog?.demo
                ? "Demonstration receipt — not a tax invoice."
                : "Payment receipt — VAT status must be confirmed by the business."}
            </p>
            <div className="event-list">
              {full.events.map((e: Item, i: number) => (
                <p key={i}>
                  {e.status}
                  <span>{timeLabel(e.created_at)}</span>
                </p>
              ))}
            </div>
            <button
              className="secondary full"
              onClick={() => {
                setDialog(null);
                book(full.service_id);
              }}
            >
              Book this wash again <ArrowRight size={16} />
            </button>
          </>
        ),
      });
    } catch (e: any) {
      setError(e.message);
    }
  };
  const nav = admin
    ? [
        ["dashboard", "Overview", LayoutDashboard],
        ["queue", "Wash queue", ListOrdered],
        ["bookings", "Bookings", CalendarDays],
        ["services", "Services", Droplets],
        ["payments", "Payments", CreditCard],
        ["reports", "Reports", BarChart3],
        ["events", "Events & competition", Sparkles],
        ["team", "Customers & team", Users],
        ["settings", "Business settings", Settings2],
      ]
    : staff
      ? [
          ["queue", "Today’s queue", ListOrdered],
          ["book", "Add walk-in", Plus],
          ["competition", "Wash Champion", Sparkles],
          ["account", "My account", UserRound],
        ]
      : [
          ["home", "Home", LayoutDashboard],
          ["competition", "Wash Champion", Sparkles],
          ["book", "Book a wash", CalendarDays],
          ["washes", "My washes", Car],
          ["rewards", "Affiliate & rewards", Gift],
          ["waitlist", "Cancellation waitlist", Clock3],
          ["account", "My account", UserRound],
        ];
  if (!catalog)
    return (
      <div className="startup">
        <BrandLogo />
        <h2>{error ? "Unable to connect" : "Getting things fresh…"}</h2>
        <p>{error || "Loading your wash experience"}</p>
        {error && (
          <button onClick={() => refresh().catch((e) => setError(e.message))}>
            Try again
          </button>
        )}
      </div>
    );
  const activeBookings = (data?.bookings || []).filter(
    (b: Item) =>
      !["Completed", "Cancelled", "Expired", "No-show"].includes(b.status),
  );
  const todayBookings = (data?.bookings || []).filter(
    (b: Item) => day(b.start_at) === day(),
  );
  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className={mobile ? "sidebar open" : "sidebar"}>
        <a
          href="#"
          className="wordmark"
          onClick={(e) => {
            e.preventDefault();
            navigate(admin ? "dashboard" : "home");
          }}
        >
          <span className="brand-icon">
            <Waves size={24} />
          </span>
          <span>
            EASTFIELD<small>AUTO WASH</small>
          </span>
        </a>
        <div className="workspace-label">
          {admin
            ? "THE OWNER’S DESK"
            : staff
              ? "WASH FLOOR"
              : "YOUR FRESH START"}
        </div>
        <nav aria-label="Main navigation">
          {nav.map(([key, label, Icon]: any) => (
            <button
              className={page === key ? "nav-item active" : "nav-item"}
              key={key}
              onClick={() => navigate(key)}
            >
              <Icon size={19} />
              <span>{label}</span>
              {page === key && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <ThemeControl />
          <div className="brand-card">
            <BrandLogo />
            <p>
              A little care.
              <br />
              <b>A whole new feeling.</b>
            </p>
          </div>
          <p className="credit">
            Crafted by <b>SKOTCH METABYTES</b>
          </p>
        </div>
      </aside>
      {mobile && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={22} />
            </button>
            <span>{catalog.settings.brand}</span>
            <ChevronRight size={14} />
            <b>
              {admin
                ? "Owner workspace"
                : staff
                  ? "Team workspace"
                  : "Your wash, simplified"}
            </b>
          </div>
          <div className="top-actions">
            {catalog.demo && (
              <label className="demo-select">
                <span className="live-dot" />
                DEMO
                <select
                  aria-label="Switch demo role"
                  value={user?.role || ""}
                  onChange={(e) => switchRole(e.target.value)}
                >
                  <option value="" disabled>
                    Explore as…
                  </option>
                  <option value="customer">Customer</option>
                  <option value="staff">Staff</option>
                  <option value="admin">Owner</option>
                </select>
              </label>
            )}
            <button
              className="icon-button notification"
              aria-label="Notifications"
              onClick={() => {
                if (!user) {
                  setAuth(true);
                  return;
                }
                setDialog({
                  title: "Your updates",
                  content: (
                    <div>
                      {data?.notifications?.length ? (
                        data.notifications.map((n: Item) => (
                          <div className="notice" key={n.id}>
                            <Bell size={17} />
                            <div>
                              {n.message}
                              <small>
                                {dateLabel(n.created_at)} ·{" "}
                                {timeLabel(n.created_at)}
                              </small>
                            </div>
                          </div>
                        ))
                      ) : (
                        <Empty title="All caught up">
                          Booking and wash updates will appear here.
                        </Empty>
                      )}
                    </div>
                  ),
                });
                run(() => api("/notifications/read", {}), "");
              }}
            >
              <Bell size={19} />
              {data?.notifications?.some((n: Item) => !n.read) && <i />}
            </button>
            <button
              className="avatar"
              onClick={() => (user ? navigate("account") : setAuth(true))}
              aria-label="Your account"
            >
              {user?.name?.[0] || <UserRound size={20} />}
            </button>
          </div>
        </header>
        {catalog.demo && (
          <div className="demo-bar">
            DEMONSTRATION{" "}
            <span>
              Fictional bookings, sample prices and simulated payments. No real
              appointments or charges.
            </span>
          </div>
        )}
        {offline && (
          <div className="offline">
            <WifiOff size={16} /> You’re offline. Your current form stays open;
            reconnect before confirming.
          </div>
        )}
        <main id="main" tabIndex={-1}>
          {error && (
            <div className="error" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {page !== "home" && (page !== "competition" || staff) && (
            <CustomerFeatures
              page={page}
              user={user}
              data={data}
              api={api}
              refresh={refresh}
              repeat={repeatBooking}
              services={catalog?.services || []}
            />
          )}
          {page === "home" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    GOOD TO SEE YOU{user ? ", " + user.name.toUpperCase() : ""}
                  </div>
                  <h1>
                    Less waiting.
                    <br className="mobile-only" /> More <em>shining.</em>
                  </h1>
                  <p>A cleaner car. A clearer day. Let’s get you booked.</p>
                </div>
                <div className="date-pill">
                  <CalendarDays size={17} />
                  {dateLabel(Date.now())}
                </div>
              </div>
              <section className="competition-promo" aria-labelledby="competition-promo-title">
                <div className="competition-promo-copy">
                  <span className="competition-promo-kicker">
                    <Sparkles size={15} aria-hidden="true" /> DECEMBER TEAM CHALLENGE
                  </span>
                  <h2 id="competition-promo-title">Who will be Eastfield’s 2026 Wash Champion?</h2>
                  <p>Outstanding care is in the running for a <strong>R3,000 prize</strong>. Eligible washes count from 1 to 31 December.</p>
                </div>
                <div className="competition-promo-action">
                  <span className="competition-prize-label">THE PRIZE</span>
                  <strong className="competition-prize">R3,000</strong>
                  <button className="competition-promo-button" onClick={() => navigate("competition")}>
                    Explore the competition <ArrowRight size={17} />
                  </button>
                </div>
              </section>
              <section className="hero">
                <div className="hero-content">
                  <span className="hero-kicker">
                    <span />A LITTLE CARE GOES A LONG WAY
                  </span>
                  <h2>
                    That fresh-car <br />
                    feeling, on your <br />
                    <em>schedule.</em>
                  </h2>
                  <p>
                    Choose your wash. Pick your time. <br />
                    We’ll take care of the rest.
                  </p>
                  <button onClick={() => book()}>
                    Book your next wash <ArrowUpRight size={20} />
                  </button>
                  <div className="hero-foot">
                    <ShieldCheck size={16} /> Clear prices <span /> Easy booking{" "}
                    <span /> Thoughtful care
                  </div>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="orbit one" />
                  <div className="orbit two" />
                  <div className="hero-logo">
                    <BrandLogo alt="" />
                  </div>
                  <div className="hero-tag">
                    <Sparkles size={17} />
                    <span>
                      FRESH LOOK. <br />
                      <b>FRESH START.</b>
                    </span>
                  </div>
                  <span className="hero-vertical">
                    AUTO CARE, WITH INTENTION.
                  </span>
                  <div className="art-lines" />
                </div>
              </section>
              <CustomerFeatures
                page={page}
                user={user}
                data={data}
                api={api}
                refresh={refresh}
                repeat={repeatBooking}
                services={catalog?.services || []}
              />
              <div className="home-bottom">
                <section>
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">MAKE IT YOURS</span>
                      <h2>A wash for every kind of day.</h2>
                    </div>
                    <button className="text-button" onClick={() => book()}>
                      View all <ArrowRight size={16} />
                    </button>
                  </div>
                  <div className="service-grid">
                    {catalog.services
                      .filter((s: Item) => !s.extra && s.active)
                      .slice(0, 3)
                      .map((s: Item, i: number) => (
                        <ServiceCard
                          key={s.id}
                          s={s}
                          index={i}
                          onClick={() => book(s.id)}
                        />
                      ))}
                  </div>
                </section>
                <section className="next-card">
                  <div className="section-heading">
                    <h3>Your next wash</h3>
                    <CalendarDays size={19} />
                  </div>
                  {activeBookings.length ? (
                    <>
                      <Badge type="green">{activeBookings.at(-1).status}</Badge>
                      <h3>{activeBookings.at(-1).service_name}</h3>
                      <p>
                        {dateLabel(activeBookings.at(-1).start_at)} ·{" "}
                        {timeLabel(activeBookings.at(-1).start_at)}
                      </p>
                      <p className="small muted">
                        {activeBookings.at(-1).vehicle_label}
                      </p>
                      <button
                        className="secondary full"
                        onClick={() => details(activeBookings.at(-1))}
                      >
                        View booking <ArrowRight size={16} />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="calendar-art">
                        <CalendarDays size={36} />
                      </div>
                      <h3>A fresh start awaits.</h3>
                      <p>
                        No upcoming wash yet.
                        <br />
                        Let’s find a time that suits you.
                      </p>
                      <button className="secondary full" onClick={() => book()}>
                        Find a slot <ArrowRight size={16} />
                      </button>
                    </>
                  )}
                  <div className="hours">
                    <Clock3 size={15} />
                    {String(catalog.settings.open).padStart(2, "0")}:00–
                    {String(catalog.settings.close).padStart(2, "0")}:00 SAST ·{" "}
                    {catalog.demo ? "Demo hours" : "Opening hours"}
                  </div>
                </section>
              </div>
              <div className="loyalty-strip">
                <span className="round-icon">
                  <Gift size={25} />
                </span>
                <div>
                  <h3>Good habits deserve good rewards.</h3>
                  <p>Collect a stamp for every completed, paid wash.</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => navigate("rewards")}
                >
                  Meet your rewards <ArrowUpRight size={18} />
                </button>
              </div>
            </>
          )}
          {page === "competition" && (
            <>
              <Heading
                eyebrow="DECEMBER 2026 · EASTFIELD TEAM CHALLENGE"
                title="Meet the Wash Champion."
                subtitle="We’re recognising consistent quality, customer care and verified work across the Eastfield wash team."
              />
              <section className="competition-public-hero">
                <div>
                  <span className="competition-promo-kicker"><Sparkles size={15} aria-hidden="true" /> THE 2026 WASH CHAMPION</span>
                  <h2>Great care deserves a bright spotlight.</h2>
                  <p>The competition runs from 1 to 31 December 2026. Eastfield will confirm the R3,000 winner after reviewing the final standings.</p>
                </div>
                <div className="competition-public-prize"><span>WINNING PRIZE</span><strong>R3,000</strong><small>1–31 December 2026</small></div>
              </section>
              <section className="competition-public-grid" aria-label="Competition details">
                <article className="panel">
                  <span className="eyebrow">HOW SCORING WORKS</span>
                  <h2>Quality first. Work verified.</h2>
                  <ul>
                    <li><b>Customer care · 60 points.</b> Average rating from verified post-wash reviews, scaled to 60. One review per completed booking.</li>
                    <li><b>Verified washes · 40 points.</b> Completed, paid washes assigned to the team member, scaled against the highest eligible total.</li>
                    <li><b>Final score · 100 points.</b> The two scores are combined. Ties go to the higher average rating, then more verified washes. If still tied, the owner will publish a witnessed draw and its result.</li>
                  </ul>
                </article>
                <article className="panel">
                  <span className="eyebrow">WHO CAN WIN</span>
                  <h2>Fair rules for every entrant.</h2>
                  <ul>
                    <li>Open to active Eastfield wash staff assigned to eligible bookings during December 2026. Customers and the owner are not entrants.</li>
                    <li>Cancelled, unpaid, refunded, duplicate and test bookings do not count. Walk-ins count only when a staff assignment is recorded.</li>
                    <li>Reviews must come from the booking customer. Self-reviews, review pressure and changing assignments to influence results are prohibited.</li>
                    <li>The owner audits booking and payment records. Any adjustment must have a recorded reason; staff may appeal before the prize is awarded.</li>
                    <li>Results remain provisional until the audit closes. The winner is notified privately and announced only with their consent.</li>
                  </ul>
                </article>
              </section>
              <p className="competition-public-note">No paid votes, popularity contest or customer purchase is required to determine the winner. The official standings are reviewed against verified booking records before the prize is awarded.</p>
            </>
          )}
          {page === "book" && (
            <Booking
              catalog={catalog}
              data={data}
              user={user}
              selected={selected}
              reschedule={reschedule}
              busy={busy}
              run={run}
              auth={() => setAuth(true)}
              done={(b: Item) => {
                setReschedule(null);
                navigate(admin ? "bookings" : staff ? "queue" : "washes");
                details(b);
              }}
            />
          )}
          {(page === "washes" || page === "bookings") && (
            <>
              <Heading
                eyebrow={admin ? "THE SCHEDULE" : "YOUR GARAGE"}
                title={admin ? "Every booking, in one place." : "Your washes."}
                subtitle="Follow progress, manage appointments, and come back for that fresh feeling."
                action={
                  <button onClick={() => book()}>
                    New booking <Plus size={17} />
                  </button>
                }
              />
              {!user ? (
                <SignIn onClick={() => setAuth(true)} />
              ) : (
                <BookingList
                  bookings={data?.bookings || []}
                  details={details}
                  book={repeatBooking}
                  cancel={(b) =>
                    confirm(
                      "Cancel this wash?",
                      "Your slot will be released. Collected payments create a refund request for the owner to process.",
                      () =>
                        api("/booking/action", { id: b.id, action: "cancel" }),
                    )
                  }
                  reschedule={(b) => {
                    setReschedule(b);
                    setSelected(b.service_id);
                    navigate("book");
                  }}
                  review={(b) =>
                    setDialog({
                      title: "How was your wash?",
                      content: (
                        <Review
                          booking={b}
                          submit={async (values) => {
                            await run(
                              () => api("/review", { id: b.id, ...values }),
                              "Thank you for your feedback",
                            );
                            setDialog(null);
                          }}
                        />
                      ),
                    })
                  }
                />
              )}
            </>
          )}
          {page === "rewards" && (
            <>
              <Heading
                eyebrow="A LITTLE THANK YOU"
                title="Fresh washes. Real perks."
                subtitle="Keep your car cared for, and let the good things add up."
              />
              <section className="rewards-card">
                <span className="eyebrow">THE EASTFIELD WASH CLUB</span>
                <Gift size={42} />
                <h2>
                  Your next reward
                  <br />
                  is getting closer.
                </h2>
                <p>
                  Complete {catalog.settings.loyaltyTarget} paid washes and earn
                  one free wash. Your chosen wash and vehicle-size surcharge are
                  covered; optional extras are charged separately.
                </p>
                <div className="stamps">
                  {Array.from(
                    { length: catalog.settings.loyaltyTarget },
                    (_, i) => (
                      <span
                        key={i}
                        className={
                          i <
                          (data?.balance || 0) % catalog.settings.loyaltyTarget
                            ? "filled"
                            : ""
                        }
                      >
                        {i <
                        (data?.balance || 0) %
                          catalog.settings.loyaltyTarget ? (
                          <Check size={27} />
                        ) : (
                          <Droplets size={23} />
                        )}
                      </span>
                    ),
                  )}
                </div>
                <p>
                  <b>{data?.balance || 0} stamps available</b> ·{" "}
                  {Math.floor(
                    (data?.balance || 0) / catalog.settings.loyaltyTarget,
                  )}{" "}
                  rewards ready
                </p>
                <button onClick={() => book()}>
                  Book your next stamp <ArrowUpRight size={18} />
                </button>
              </section>
              <div className="three-explain">
                {[
                  [
                    "01",
                    "Book a wash",
                    "Choose a service and a time that fits your day.",
                  ],
                  [
                    "02",
                    "Leave feeling fresh",
                    "Each completed, paid wash earns one stamp. Free reward washes do not earn stamps.",
                  ],
                  [
                    "03",
                    "Enjoy the reward",
                    "Redeem at checkout. Refunds reverse earned stamps.",
                  ],
                ].map((x) => (
                  <div key={x[0]}>
                    <span>{x[0]}</span>
                    <h3>{x[1]}</h3>
                    <p>{x[2]}</p>
                  </div>
                ))}
              </div>
            </>
          )}
          {page === "account" && (
            <>
              <Heading
                eyebrow="MAKE YOURSELF AT HOME"
                title={user ? `${user.name}’s account.` : "Your account."}
                subtitle="Your details, your vehicles, your preferences."
              />
              {!user ? (
                <SignIn onClick={() => setAuth(true)} />
              ) : (
                <div className="two-column">
                  <section className="panel">
                    <h3>Your details</h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        run(() =>
                          api("/profile", {
                            name: f.get("name"),
                            marketingConsent: f.get("marketing") === "on",
                            phone: f.get("phone"),
                            whatsappServiceUpdates: f.get("whatsappUpdates") === "on",
                          }),
                        );
                      }}
                    >
                      <label>
                        Name
                        <input name="name" defaultValue={user.name} required />
                      </label>
                      <label>
                        Email
                        <input value={user.email} disabled />
                      </label>
                      <label>Mobile number<input name="phone" type="tel" autoComplete="tel" placeholder="e.g. 082 123 4567" defaultValue={user.phone || ""} /></label>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          name="marketing"
                          defaultChecked={user.marketing_consent}
                        />{" "}
                        I’d like offers when marketing delivery is enabled.
                      </label>
                      <label className="checkbox"><input type="checkbox" name="whatsappUpdates" defaultChecked={user.whatsapp_service_updates} /> Send essential booking updates to me on WhatsApp when available.</label>
                      <p className="small muted">
                        WhatsApp delivery is not connected yet. Your opt-in is stored securely and will not trigger messages until a provider is activated.
                      </p>
                      <button disabled={busy}>Save details</button>
                    </form>
                    <button className="text-button danger" onClick={logout}>
                      <LogOut size={17} /> Sign out
                    </button>
                  </section>
                  <section className="panel">
                    <h3>Your vehicles</h3>
                    {data?.vehicles.map((v: Item) => (
                      <div className="vehicle-row" key={v.id}>
                        <Car size={25} />
                        <div>
                          <b>
                            {v.make} {v.model}
                          </b>
                          <small>
                            {v.colour} · {v.registration} · {v.category}
                          </small>
                        </div>
                        <button
                          className="text-button"
                          onClick={() =>
                            setDialog({
                              title: "Edit your vehicle",
                              content: (
                                <VehicleForm
                                  vehicle={v}
                                  busy={busy}
                                  submit={async (values) => {
                                    const result = await run(
                                      () =>
                                        api("/vehicle/update", {
                                          ...values,
                                          id: v.id,
                                        }),
                                      "Vehicle updated",
                                    );
                                    if (result) setDialog(null);
                                    return result;
                                  }}
                                />
                              ),
                            })
                          }
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                    <VehicleForm
                      submit={(values) =>
                        run(() => api("/vehicles", values), "Vehicle saved")
                      }
                      busy={busy}
                    />
                  </section>
                  <section className="panel">
                    <h3>Privacy & account support</h3>
                    <p>
                      We use your details to manage bookings, payments and
                      service updates. Marketing consent is separate and
                      optional.
                    </p>
                    <p>Submit a request to access, correct or delete your account information. Deletion requests are reviewed because some transaction records may need to be retained.</p>
                    <form onSubmit={(e)=>{e.preventDefault();const form=e.currentTarget;const f=new FormData(form);run(async()=>{await api("/privacy-request",{kind:f.get("kind"),details:f.get("details")});await refresh();form.reset();},"Privacy request submitted");}}>
                      <label>Request type<select name="kind"><option value="access">Access my information</option><option value="correction">Correct my information</option><option value="deletion">Request account deletion</option></select></label>
                      <label>Details<textarea name="details" minLength={8} maxLength={1000} required placeholder="Tell us what you need help with." /></label>
                      <button disabled={busy}>Submit privacy request</button>
                    </form>
                    {(data?.privacyRequests||[]).map((r:Item)=><p key={r.id} className="small">Request {r.kind} · <b>{r.status.replace("_"," ")}</b>{r.resolution ? ` · ${r.resolution}` : ""}</p>)}
                    {catalog.settings.phone ? (
                      <a
                        className="button secondary"
                        href={`https://wa.me/${catalog.settings.phone}?text=${encodeURIComponent("Hello, I need help with my Eastfield account.")}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Message the business <ArrowUpRight size={16} />
                      </a>
                    ) : (
                      <p className="muted">
                        The owner needs to configure a support number before
                        launch.
                      </p>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
          {page === "dashboard" && admin && (
            <>
              <Heading
                eyebrow="THE OWNER’S DESK"
                title={`Let’s make it a good day, ${user.name}.`}
                subtitle="A clear view of your wash floor and the numbers that matter."
                action={
                  <button
                    onClick={() => {
                      setSelected("signature");
                      navigate("book");
                    }}
                  >
                    <Plus size={18} /> Add walk-in
                  </button>
                }
              />
              <div className="metric-grid">
                {[
                  ["Today’s bookings", todayBookings.length, CalendarDays],
                  [
                    "On the wash floor",
                    todayBookings.filter((b: Item) =>
                      ["Washing", "Quality check"].includes(b.status),
                    ).length,
                    Droplets,
                  ],
                  [
                    "Completed today",
                    todayBookings.filter((b: Item) => b.status === "Completed")
                      .length,
                    CheckCircle2,
                  ],
                  [
                    "Collected today",
                    money(
                      (data?.payments || [])
                        .filter(
                          (p: Item) =>
                            p.status === "paid" && day(p.paid_at) === day(),
                        )
                        .reduce((s: number, p: Item) => s + p.amount, 0),
                    ),
                    CreditCard,
                  ],
                ].map(([label, value, Icon]: any, i) => (
                  <div
                    className={"metric " + (i === 3 ? "dark" : "")}
                    key={label}
                  >
                    <span>
                      {label}
                      <Icon size={19} />
                    </span>
                    <strong>{value}</strong>
                    <small>
                      {i === 3
                        ? "Gross collections · refunds reported separately"
                        : "Africa/Johannesburg · today"}
                    </small>
                  </div>
                ))}
              </div>
              <div className="section-heading">
                <h2>On the schedule</h2>
                <button
                  className="text-button"
                  onClick={() => navigate("queue")}
                >
                  Open wash queue <ArrowRight size={17} />
                </button>
              </div>
              <Queue
                bookings={todayBookings}
                staff={data?.staff || []}
                searchEnabled={false}
                update={update}
                details={details}
                busy={busy}
              />
              <div className="two-column lower">
                <section className="panel">
                  <h3>Needs your attention</h3>
                  <p>
                    <b>
                      {
                        (data?.bookings || []).filter(
                          (b: Item) =>
                            b.payment_status === "unpaid" &&
                            !["Cancelled", "Expired"].includes(b.status),
                        ).length
                      }
                    </b>{" "}
                    unpaid bookings
                  </p>
                  <p>
                    <b>
                      {
                        (data?.bookings || []).filter(
                          (b: Item) => b.payment_status === "needs-review",
                        ).length
                      }
                    </b>{" "}
                    payments need reconciliation
                  </p>
                  <p>
                    <b>
                      {
                        (data?.refunds || []).filter(
                          (r: Item) => r.status === "requested",
                        ).length
                      }
                    </b>{" "}
                    refund requests
                  </p>
                  <button
                    className="text-button"
                    onClick={() => navigate("payments")}
                  >
                    Review payments <ArrowRight size={16} />
                  </button>
                </section>
                <section className="panel">
                  <div className="section-heading">
                    <h3>Recent activity</h3>
                    <button
                      className="text-button"
                      onClick={() =>
                        setDialog({
                          title: "Audit trail",
                          content: (
                            <div>
                              {data?.audit.map((a: Item) => (
                                <div className="notice" key={a.id}>
                                  <div>
                                    <b>
                                      {a.actor} · {a.action}
                                    </b>
                                    <small>
                                      {dateLabel(a.created_at)}{" "}
                                      {timeLabel(a.created_at)}
                                    </small>
                                    <small>{a.entity_id}</small>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ),
                        })
                      }
                    >
                      View all
                    </button>
                  </div>
                  {data?.audit.slice(0, 4).map((a: Item) => (
                    <div className="audit" key={a.id}>
                      <span>
                        {a.actor}
                        <small>{a.action.replaceAll(".", " ")}</small>
                      </span>
                      <small>{timeLabel(a.created_at)}</small>
                    </div>
                  ))}
                  {!data?.audit.length && (
                    <p className="muted">
                      Your team’s actions will appear here.
                    </p>
                  )}
                </section>
              </div>
            </>
          )}
          {page === "queue" && (admin || staff) && (
            <>
              <Heading
                eyebrow="THE WASH FLOOR"
                title="Today’s queue."
                subtitle="Keep things flowing, one fresh car at a time. Updates refresh every 12 seconds."
                action={
                  <button onClick={() => navigate("book")}>
                    <Plus size={17} /> Add walk-in
                  </button>
                }
              />
              <Queue
                bookings={todayBookings}
                staff={data?.staff || []}
                update={update}
                details={details}
                busy={busy}
              />
            </>
          )}
          {page === "services" && admin && (
            <>
              <Heading
                eyebrow="THE MENU"
                title="Care, at the right price."
                subtitle="Changes apply to new bookings. Existing prices and durations stay protected."
                action={
                  <button
                    onClick={() =>
                      setDialog({
                        title: "Add a service",
                        content: (
                          <ServiceEditor
                            s={{
                              name: "",
                              description: "",
                              price: 8000,
                              duration: 30,
                              extra: false,
                            }}
                            busy={busy}
                            save={async (values) => {
                              const result = await run(
                                () => api("/service", values),
                                "Service added",
                              );
                              if (result) setDialog(null);
                            }}
                          />
                        ),
                      })
                    }
                  >
                    <Plus size={17} /> Add service
                  </button>
                }
              />
              <div className="two-column">
                {catalog.services.map((s: Item) => (
                  <ServiceEditor
                    key={s.id}
                    s={s}
                    busy={busy}
                    save={(v) =>
                      run(() => api("/service", v), "Service updated")
                    }
                  />
                ))}
              </div>
            </>
          )}
          {page === "settings" && admin && (
            <>
              <Heading
                eyebrow="SET UP YOUR BUSINESS"
                title="The way you wash."
                subtitle="Control availability, booking policies and how customers find you."
              />
              <SettingsForm
                settings={catalog.settings}
                busy={busy}
                save={(v) =>
                  run(() => api("/settings", v), "Business settings updated")
                }
              />
              <section className="panel lower">
                <h3>Promotions</h3>
                {data?.promotions?.map((p: Item) => (
                  <div className="audit" key={p.code}>
                    <b>
                      {p.code} · {p.discount}% off
                    </b>
                    <button
                      className="text-button"
                      onClick={() =>
                        run(() =>
                          api("/promotion", { ...p, active: !p.active }),
                        )
                      }
                    >
                      {p.active ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                ))}
                <form
                  className="inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    run(
                      () =>
                        api("/promotion", {
                          code: f.get("code"),
                          discount: Number(f.get("discount")),
                          active: true,
                        }),
                      "Promotion created",
                    );
                  }}
                >
                  <label>
                    Code
                    <input
                      name="code"
                      required
                      maxLength={25}
                      placeholder="FRESH10"
                    />
                  </label>
                  <label>
                    Discount %
                    <input
                      type="number"
                      name="discount"
                      min="1"
                      max="80"
                      defaultValue="10"
                    />
                  </label>
                  <button disabled={busy}>Add promotion</button>
                </form>
              </section>
            </>
          )}
          {page === "payments" && admin && (
            <>
              <Heading
                eyebrow="MONEY, MADE CLEAR"
                title="Payments & refunds."
                subtitle="Collected payments are separate from booking value. Refund requests are not completed refunds."
              />
              <Payments data={data} run={run} confirm={confirm} busy={busy} />
            </>
          )}
          {page === "reports" && admin && (
            <>
              <Heading
                eyebrow="KNOW YOUR NUMBERS"
                title="A clearer view of business."
                subtitle="Collections and completed refunds, grouped by actual transaction dates in South African time."
              />
              <Reports data={data} />
              <section className="panel operations-panel">
                <h2>Cancellation waitlist</h2>
                {(data?.waitlist||[]).length ? data?.waitlist?.map((entry:Item)=><div className="waitlist-entry" key={entry.id}><b>{entry.customer_name} · {entry.service_name}</b><span>{entry.preferred_date} · {entry.status}{entry.phone?` · ${entry.phone}`:""}</span>{entry.status==="waiting"&&<form onSubmit={(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);run(async()=>{await api("/waitlist/offer",{id:entry.id,startAt:f.get("startAt")});await refresh();},"Slot offer sent in app");}}><label>Offer a slot<input type="datetime-local" name="startAt" required /></label><button disabled={busy}>Offer slot</button></form>}{entry.status==="offered"&&<p className="small muted">Offer sent. It expires after 30 minutes; booking still needs to be confirmed.</p>}</div>):<p className="muted">No active waitlist requests.</p>}
              </section>
            </>
          )}
          {page === "events" && admin && (
            <>
              <Heading
                eyebrow="EASTFIELD EVENTS PORTAL"
                title="The 2026 Wash Champion."
                subtitle="A fair, evidence-led team challenge. Competition runs through 31 December 2026; the R3,000 winner is confirmed after the final review."
              />
              <section className="panel competition-hero">
                <span className="eyebrow">THE PRIZE</span>
                <h2>R3,000 for outstanding wash care</h2>
                <p>Ranked from verified work and customer feedback. No popularity contest, paid votes or self-votes.</p>
              </section>
              <section className="panel competition-rules">
                <h2>How the champion is chosen</h2>
                <ol>
                  <li><b>Customer care · 60 points.</b> Average verified post-wash customer rating, scaled to 60. Only one review per completed booking counts; ratings are tied to the assigned washer.</li>
                  <li><b>Verified washes · 40 points.</b> Completed, paid washes assigned to the staff member, scaled against the highest eligible total in the competition period.</li>
                  <li><b>Final score.</b> Quality points plus wash-volume points, out of 100. A tie is broken by the higher customer rating, then more verified washes. If still tied, the owner publishes a witnessed draw and its result.</li>
                </ol>
                <h3>Competition terms</h3>
                <ul>
                  <li>Open to active Eastfield wash staff assigned to eligible bookings between 1 and 31 December 2026. The owner and customers are not entrants.</li>
                  <li>Only completed, paid washes in the live booking system count. Cancelled, unpaid, refunded, duplicate, test and walk-in jobs without a recorded staff assignment are excluded.</li>
                  <li>Ratings must come from the customer account that made the booking. One rating per booking; staff must not solicit a particular score, review themselves or alter booking assignments to influence standings.</li>
                  <li>The owner will review assignment and payment records before confirming the winner. Suspected manipulation is investigated against the audit trail; affected entries can be removed with a recorded reason and staff may appeal before the prize is awarded.</li>
                  <li>Standings are provisional until the audit closes. The winner is notified privately and announced only with their consent. Prize payment is R3,000, with no purchase or customer vote required.</li>
                </ul>
                <p className="small muted">The portal currently calculates from existing assignment, payment, completion and review records. It shows no fabricated results; entries without a recorded assignment or review cannot earn the related points.</p>
              </section>
              <section className="panel">
                <h2>Current verified standings</h2>
                {(() => {
                  const entrants = new Map<string, any>();
                  (data?.bookings || []).filter((b: Item) => b.assigned_to && b.status === "Completed" && b.payment_status === "paid" && Date.parse(b.start_at) >= Date.parse("2026-12-01T00:00:00+02:00") && Date.parse(b.start_at) < Date.parse("2027-01-01T00:00:00+02:00")).forEach((b: Item) => {
                    const e = entrants.get(b.assigned_to) || {name:b.assigned_name || `Team member ${b.assigned_to.slice(0,6)}`, washes:0, rating:0, rated:0};
                    e.washes++;
                    if (b.rating) { e.rating += Number(b.rating); e.rated++; }
                    entrants.set(b.assigned_to,e);
                  });
                  const list = [...entrants.values()];
                  const max = Math.max(1,...list.map(e=>e.washes));
                  list.forEach(e=>{e.average=e.rated?e.rating/e.rated:0;e.score=(e.average/5*60)+(e.washes/max*40);});
                  list.sort((a,b)=>b.score-a.score||b.average-a.average||b.washes-a.washes||a.name.localeCompare(b.name));
                  return list.length ? <div className="table-wrap"><table><thead><tr><th>Rank</th><th>Washer</th><th>Score</th><th>Verified washes</th><th>Average rating</th></tr></thead><tbody>{list.map((e,i)=><tr key={e.name}><td>{i+1}</td><td>{e.name}</td><td>{e.score.toFixed(1)} / 100</td><td>{e.washes}</td><td>{e.rated?`${e.average.toFixed(2)} / 5 (${e.rated})`:"No rated washes yet"}</td></tr>)}</tbody></table></div> : <p>No eligible completed, paid washes with a staff assignment are recorded yet.</p>;
                })()}
              </section>
            </>
          )}
          {page === "team" && admin && (
            <>
              <Heading
                eyebrow="THE PEOPLE BEHIND THE SHINE"
                title="Customers & team."
                subtitle="Roles are enforced by the server. Changing a role revokes that person’s active sessions."
              />
              <section className="panel privacy-admin-panel">
                <h2>Privacy requests</h2>
                {(data?.privacyRequests||[]).length ? data?.privacyRequests?.map((r:Item)=><div className="waitlist-entry" key={r.id}><b>{r.customer_name} · {r.kind}</b><span>{r.email} · {new Date(r.created_at).toLocaleDateString("en-ZA")}</span><p>{r.details}</p><label>Staff note<input id={`privacy-${r.id}`} maxLength={1000} placeholder="Resolution note" /></label><div className="button-row"><button className="secondary" disabled={busy} onClick={()=>run(async()=>{await api("/privacy-request/review",{id:r.id,status:"in_review",resolution:(document.getElementById(`privacy-${r.id}`) as HTMLInputElement)?.value});await refresh();},"Request marked in review")}>Mark in review</button><button disabled={busy} onClick={()=>run(async()=>{await api("/privacy-request/review",{id:r.id,status:"completed",resolution:(document.getElementById(`privacy-${r.id}`) as HTMLInputElement)?.value});await refresh();},"Request completed")}>Complete request</button><button className="text-button danger" disabled={busy} onClick={()=>run(async()=>{await api("/privacy-request/review",{id:r.id,status:"declined",resolution:(document.getElementById(`privacy-${r.id}`) as HTMLInputElement)?.value||"Please contact the business for assistance."});await refresh();},"Request declined")}>Decline</button></div></div>):<p className="muted">No open privacy requests.</p>}
              </section>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Manage access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.customers.map((c: Item) => (
                      <tr key={c.id}>
                        <td>
                          <b>{c.name}</b>
                        </td>
                        <td>{c.email}</td>
                        <td>
                          <Badge>{c.role}</Badge>
                        </td>
                        <td>
                          <select
                            aria-label={"Role for " + c.name}
                            value={c.role}
                            disabled={c.id === user.id || busy}
                            onChange={(e) =>
                              confirm(
                                "Change this person’s access?",
                                `${c.name} will become ${e.target.value}. Their current sessions will end.`,
                                () =>
                                  api("/role", {
                                    id: c.id,
                                    role: e.target.value,
                                  }),
                              )
                            }
                          >
                            {["customer", "staff", "admin"].map((r) => (
                              <option key={r}>{r}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="wash-address">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(catalog.settings.address || "Cnr Kukuku and Red Square Road, Ext 23, Vosloorus, 1475")}`}
              target="_blank"
              rel="noreferrer"
            >
              <MapPin size={16} />{" "}
              {catalog.settings.address ||
                "Cnr Kukuku and Red Square Road, Ext 23, Vosloorus, 1475"}
            </a>
          </p>
          <footer>
            <span>
              EASTFIELD <b>•</b> A fresh start, every time.
            </span>
            <span>
              {catalog.demo
                ? "Demo prices & hours"
                : "ZAR · South African time"}{" "}
              <span className="footer-dot">•</span> Powered by SKOTCH METABYTES
            </span>
          </footer>
        </main>
      </div>
      {busy && <div className="busy-line" role="status" aria-label="Saving" />}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {toast}
        </div>
      )}
      {(dialog || auth) && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setDialog(null);
              setAuth(false);
            }
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
          >
            <div className="modal-heading">
              <h2 id="dialog-title">
                {auth ? "Your fresh start." : dialog?.title}
              </h2>
              <button
                className="icon-button"
                aria-label="Close dialog"
                onClick={() => {
                  setDialog(null);
                  setAuth(false);
                }}
              >
                <X size={22} />
              </button>
            </div>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            {auth ? (
              <AuthForm
                demo={catalog.demo}
                recoveryEnabled={catalog.recoveryEnabled}
                busy={busy}
                signIn={async (path, values) => {
                  const result = await run(
                    () => api(path, values),
                    "Welcome back",
                  );
                  if (result) setAuth(false);
                }}
              />
            ) : (
              dialog?.content
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function Heading({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {action}
    </div>
  );
}
function ServiceCard({
  s,
  index,
  onClick,
}: {
  s: Item;
  index: number;
  onClick: () => void;
}) {
  const Icon = [Droplets, Waves, Sparkles, Car][index % 4];
  return (
    <button
      className={"service-card " + (s.id === "signature" ? "featured" : "")}
      onClick={onClick}
    >
      <div className="service-top">
        <span className="service-icon">
          <Icon size={25} />
        </span>
        {s.id === "signature" && (
          <span className="popular">THE EVERYDAY FAVOURITE</span>
        )}
        <ArrowUpRight size={18} />
      </div>
      <h3>{s.name}</h3>
      <p>{s.description}</p>
      <div className="service-footer">
        <strong>
          {money(s.price)}
          <small> / standard</small>
        </strong>
        <span>
          <Clock3 size={13} />
          {s.duration} min
        </span>
      </div>
    </button>
  );
}
function SignIn({ onClick }: { onClick: () => void }) {
  return (
    <section className="panel signin-prompt">
      <UserRound size={40} />
      <h2>A space for your car.</h2>
      <p>Sign in to save vehicles, manage your washes and collect rewards.</p>
      <button onClick={onClick}>
        Sign in or create account <ArrowRight size={17} />
      </button>
    </section>
  );
}
function AuthForm({
  demo,
  recoveryEnabled,
  busy,
  signIn,
}: {
  demo: boolean;
  recoveryEnabled: boolean;
  busy: boolean;
  signIn: (p: string, b: any) => void;
}) {
  const [signup, setSignup] = useState(false);
  const [token, setToken] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get("reset") || "",
  );
  const [recovery, setRecovery] = useState(!!token);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (token)
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
  }, []);
  if (recovery)
    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (pending) return;
          const values = Object.fromEntries(new FormData(e.currentTarget));
          if (token && values.password !== values.confirm) {
            setProblem("Passwords do not match.");
            return;
          }
          setPending(true);
          setProblem("");
          setFeedback("");
          try {
            const result = await api(
              token ? "/auth/reset" : "/auth/forgot",
              token
                ? { token, password: values.password }
                : { email: values.email },
            );
            if (token) {
              setToken("");
              setRecovery(false);
              setFeedback("Password updated. Sign in with your new password.");
            } else setFeedback(result.message);
          } catch (e: any) {
            setProblem(e.message);
          } finally {
            setPending(false);
          }
        }}
      >
        <h3>{token ? "Choose a new password" : "Reset your password"}</h3>
        <p>
          {token
            ? "Use at least 12 characters. Updating your password signs out all devices."
            : "Enter your account email and we’ll send a link that expires in 20 minutes."}
        </p>
        {problem && (
          <p role="alert" className="error">
            {problem}
          </p>
        )}
        {feedback && <p role="status">{feedback}</p>}
        {token ? (
          <>
            <label>
              New password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
                required
              />
            </label>
          </>
        ) : (
          <label>
            Email address
            <input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
            />
          </label>
        )}
        <button className="full" disabled={pending}>
          {pending
            ? "Please wait…"
            : token
              ? "Save new password"
              : "Send reset link"}
        </button>
        <button
          type="button"
          className="text-button"
          disabled={pending}
          onClick={() => {
            setRecovery(false);
            setToken("");
            setFeedback("");
            setProblem("");
          }}
        >
          Back to sign in
        </button>
      </form>
    );

  return (
    <>
      {feedback && <p role="status">{feedback}</p>}
      {demo && (
        <div className="demo-auth">
          <Badge type="green">FICTIONAL DEMO ACCOUNT</Badge>
          <p>
            Explore the complete customer experience without sharing personal
            details.
          </p>
          <button
            className="full"
            disabled={busy}
            onClick={() => signIn("/auth/demo", { role: "customer" })}
          >
            Continue as Thabo <ArrowRight size={17} />
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          signIn(
            signup ? "/auth/signup" : "/auth/login",
            Object.fromEntries(new FormData(e.currentTarget)),
          );
        }}
      >
        {signup && (
          <label>
            Your name
            <input name="name" autoComplete="name" required />
          </label>
        )}
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={signup ? "new-password" : "current-password"}
            maxLength={256}
            minLength={signup ? 12 : 1}
            required
          />
        </label>
        {signup && <small className="muted">Use at least 12 characters.</small>}
        <button className="full" disabled={busy}>
          {signup ? "Create account" : "Sign in"}
        </button>
      </form>
      <button className="text-button" onClick={() => setSignup(!signup)}>
        {signup
          ? "Already have an account? Sign in"
          : "New here? Create an account"}
      </button>
      {recoveryEnabled ? (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setRecovery(true);
            setFeedback("");
          }}
        >
          Forgot your password?
        </button>
      ) : (
        <p className="small muted">
          Need help signing in? Contact the business for account support.
        </p>
      )}
    </>
  );
}
function VehicleForm({
  submit,
  busy,
  vehicle,
}: {
  submit: (v: Item) => Promise<any>;
  busy: boolean;
  vehicle?: Item;
}) {
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await submit(Object.fromEntries(new FormData(form)))) form.reset();
      }}
    >
      <div className="form-grid">
        <label>
          Make
          <input
            required
            name="make"
            defaultValue={vehicle?.make}
            placeholder="Volkswagen"
            maxLength={60}
          />
        </label>
        <label>
          Model
          <input
            required
            name="model"
            defaultValue={vehicle?.model}
            placeholder="Polo"
            maxLength={60}
          />
        </label>
        <label>
          Colour
          <input
            required
            name="colour"
            defaultValue={vehicle?.colour}
            placeholder="White"
            maxLength={30}
          />
        </label>
        <label>
          Registration
          <input
            required
            name="registration"
            defaultValue={vehicle?.registration}
            placeholder="AB 12 CD GP"
            maxLength={20}
          />
        </label>
      </div>
      <label>
        Vehicle type
        <select name="category" defaultValue={vehicle?.category}>
          <option value="standard">Hatchback / sedan</option>
          <option value="suv">SUV / bakkie</option>
        </select>
      </label>
      <button className="secondary full" disabled={busy}>
        <Plus size={16} /> Save vehicle
      </button>
    </form>
  );
}
function Booking({
  catalog,
  data,
  user,
  selected,
  reschedule,
  busy,
  run,
  auth,
  done,
}: {
  catalog: Item;
  data: Item | null;
  user: Item;
  selected: string;
  reschedule: Item | null;
  busy: boolean;
  run: (f: () => Promise<any>, s?: string) => Promise<any>;
  auth: () => void;
  done: (b: Item) => void;
}) {
  const [step, setStep] = useState(reschedule ? 3 : 0),
    [draft, setDraft] = useState<Item>(() => {
      try {
        const d = JSON.parse(sessionStorage.getItem("eastfield-draft") || "{}");
        return {
          ...d,
          serviceId: selected,
          vehicleId: d.vehicleId || "",
          category: d.category || "standard",
          extras: d.repeat ? d.extras || [] : [],
          date: d.date || day(Date.now() + 86400000),
          time: "",
          method: "arrival",
          key: crypto.randomUUID(),
          promo: "",
          reward: false,
        };
      } catch {
        return {
          serviceId: selected,
          vehicleId: "",
          category: "standard",
          extras: [],
          date: day(Date.now() + 86400000),
          time: "",
          method: "arrival",
          key: crypto.randomUUID(),
        };
      }
    }),
    [slots, setSlots] = useState<string[]>([]),
    [loading, setLoading] = useState(false),
    [quote, setQuote] = useState<Item | null>(null),
    [localError, setLocalError] = useState(""),
    [success, setSuccess] = useState<Item | null>(null),
    [addVehicle, setAddVehicle] = useState(false);
  const walkin = user && ["admin", "staff"].includes(user.role),
    service = catalog.services.find((s: Item) => s.id === draft.serviceId),
    patch = (x: Item) => {
      setDraft((d) => ({ ...d, ...x }));
      setLocalError("");
    };
  useEffect(() => {
    sessionStorage.setItem("eastfield-draft", JSON.stringify(draft));
  }, [draft]);
  useEffect(() => {
    let cancelled = false;
    setQuote(null);
    api("/quote", draft)
      .then((q) => {
        if (!cancelled) setQuote(q);
      })
      .catch((e) => {
        if (!cancelled) setLocalError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [
    draft.serviceId,
    draft.category,
    JSON.stringify(draft.extras),
    draft.promo,
    draft.reward,
    user?.id,
  ]);
  useEffect(() => {
    if (step !== 3) return;
    let cancelled = false;
    setLoading(true);
    setSlots([]);
    api("/availability", { ...draft, exclude: reschedule?.id })
      .then((r) => {
        if (!cancelled) setSlots(r.slots);
      })
      .catch((e) => {
        if (!cancelled) setLocalError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    step,
    draft.date,
    draft.category,
    JSON.stringify(draft.extras),
    draft.serviceId,
    reschedule?.id,
  ]);
  const advance = () => {
    if (step === 1) {
      if (walkin) {
        if (
          !draft.customerName ||
          !draft.make ||
          !draft.model ||
          !draft.colour ||
          !draft.registration
        ) {
          setLocalError("Please fill in the customer and vehicle details.");
          return;
        }
      } else if (!user) {
        auth();
        return;
      } else if (!draft.vehicleId) {
        setLocalError("Choose or save a vehicle to continue.");
        return;
      }
    }
    if (step === 3 && !draft.time) {
      setLocalError("Choose an available time.");
      return;
    }
    setStep((s) => s + 1);
    setLocalError("");
  };
  const submit = async () => {
    if (!user) {
      auth();
      return;
    }
    const start = `${draft.date}T${draft.time}:00+02:00`;
    const result = await run(
      async () => {
        if (reschedule) {
          await api("/booking/action", {
            id: reschedule.id,
            action: "reschedule",
            start,
          });
          return { ...reschedule, start_at: start };
        }
        return api("/bookings", { ...draft, start, walkin: !!walkin });
      },
      reschedule ? "Appointment moved" : "",
    );
    if (result) {
      sessionStorage.removeItem("eastfield-draft");
      setSuccess(result);
      if (draft.method === "online") {
        try {
          const checkout = await api("/checkout", { id: result.id });
          continueToCheckout(checkout);
        } catch (e: any) {
          setLocalError(e.message);
        }
      }
    }
  };
  if (success)
    return (
      <div className="confirmation panel">
        <div className="confirm-icon">
          <CheckCircle2 size={48} />
        </div>
        <span className="eyebrow">
          {catalog.demo ? "DEMO RESERVATION" : "RESERVATION ACCEPTED"}
        </span>
        <h1>
          {draft.method === "online"
            ? "Your slot is held."
            : "You’re on the schedule."}
        </h1>
        <p>
          {draft.method === "online"
            ? "Complete payment within 10 minutes to confirm."
            : "One less thing to think about. We’ll see you soon."}
        </p>
        <div className="confirmation-ticket">
          <span>{success.reference}</span>
          <h2>{success.service_name}</h2>
          <p>
            {dateLabel(success.start_at)} · {timeLabel(success.start_at)} SAST
          </p>
          <p>{success.vehicle_label}</p>
          <strong>{money(success.total)}</strong>
          <Badge>
            {success.payment_status === "paid"
              ? "Paid"
              : draft.method === "online"
                ? "Payment pending"
                : "Payment due at the wash"}
          </Badge>
        </div>
        {localError && <p className="error">{localError}</p>}
        {draft.method === "demo" && success.payment_status !== "paid" && (
          <button
            disabled={busy}
            onClick={async () => {
              const result = await run(
                () =>
                  api("/payment/record", { id: success.id, method: "demo" }),
                "Demo payment recorded — no real charge",
              );
              if (result) setSuccess({ ...success, payment_status: "paid" });
            }}
          >
            Simulate successful payment
          </button>
        )}
        {draft.method === "online" && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const c = await api("/checkout", { id: success.id });
                continueToCheckout(c);
              }, "")
            }
          >
            Continue to secure checkout
          </button>
        )}
        <button className="secondary" onClick={() => done(success)}>
          View my booking <ArrowRight size={17} />
        </button>
        {catalog.settings.address && (
          <a
            className="text-button"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(catalog.settings.address)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MapPin size={16} /> Get directions
          </a>
        )}
      </div>
    );
  return (
    <>
      <Heading
        eyebrow={
          reschedule
            ? "A CHANGE OF PLANS"
            : walkin
              ? "WELCOME TO THE WASH"
              : "YOUR NEXT FRESH START"
        }
        title={
          reschedule
            ? "Find a better time."
            : walkin
              ? "Add a walk-in."
              : "Make time for a little shine."
        }
        subtitle="Clear prices. A time that suits you. A car you’ll love stepping into."
      />
      <div className="booking-steps">
        {[
          "Your wash",
          "Your vehicle",
          "The extras",
          "Date & time",
          "Review",
        ].map((s, i) => (
          <button
            key={s}
            className={step === i ? "current" : step > i ? "complete" : ""}
            disabled={i > step || !!reschedule}
            onClick={() => setStep(i)}
          >
            <span>{i < step ? <Check size={14} /> : i + 1}</span>
            {s}
          </button>
        ))}
      </div>
      <div className="booking-layout">
        <section className="booking-panel">
          <div className="eyebrow">STEP {step + 1} OF 5</div>
          <h2>
            {
              [
                "What kind of fresh?",
                "Tell us about your vehicle.",
                "A little extra care?",
                "When works for you?",
                "Looking good. Let’s make it official.",
              ][step]
            }
          </h2>
          {localError && (
            <div className="error" role="alert">
              {localError}
            </div>
          )}
          {step === 0 && (
            <div className="choice-grid">
              {catalog.services
                .filter((s: Item) => !s.extra && s.active)
                .map((s: Item, i: number) => (
                  <div
                    className={
                      draft.serviceId === s.id ? "choice selected" : "choice"
                    }
                    key={s.id}
                  >
                    <ServiceCard
                      s={s}
                      index={i}
                      onClick={() => patch({ serviceId: s.id, time: "" })}
                    />
                    {draft.serviceId === s.id && (
                      <span className="choice-check">
                        <Check size={14} />
                      </span>
                    )}
                  </div>
                ))}
            </div>
          )}
          {step === 1 &&
            (walkin ? (
              <div className="form-grid">
                {[
                  ["customerName", "Customer name"],
                  ["make", "Make"],
                  ["model", "Model"],
                  ["colour", "Colour"],
                  ["registration", "Registration"],
                ].map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      value={draft[key] || ""}
                      maxLength={60}
                      onChange={(e) => patch({ [key]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  Vehicle type
                  <select
                    value={draft.category}
                    onChange={(e) => patch({ category: e.target.value })}
                  >
                    <option value="standard">Hatchback / sedan</option>
                    <option value="suv">SUV / bakkie</option>
                  </select>
                </label>
              </div>
            ) : !user ? (
              <SignIn onClick={auth} />
            ) : (
              <>
                <div className="vehicle-choices">
                  {data?.vehicles.map((v: Item) => (
                    <button
                      className={
                        draft.vehicleId === v.id
                          ? "vehicle-choice selected"
                          : "vehicle-choice"
                      }
                      key={v.id}
                      onClick={() =>
                        patch({ vehicleId: v.id, category: v.category })
                      }
                    >
                      <Car size={29} />
                      <span>
                        <b>
                          {v.make} {v.model}
                        </b>
                        <small>
                          {v.colour} · {v.registration}
                        </small>
                      </span>
                      {draft.vehicleId === v.id && <CheckCircle2 size={20} />}
                    </button>
                  ))}
                </div>
                <button
                  className="text-button"
                  onClick={() => setAddVehicle(!addVehicle)}
                >
                  <Plus size={17} /> Add another vehicle
                </button>
                {(addVehicle || !data?.vehicles.length) && (
                  <VehicleForm
                    busy={busy}
                    submit={async (v) => {
                      const r = await run(
                        () => api("/vehicles", v),
                        "Vehicle saved",
                      );
                      if (r) {
                        patch({ vehicleId: r.id, category: v.category });
                        setAddVehicle(false);
                      }
                      return r;
                    }}
                  />
                )}
              </>
            ))}
          {step === 2 && (
            <>
              <p className="muted">
                Optional finishing touches. Extras add time, so we’ll check
                availability with these included.
              </p>
              {catalog.services
                .filter((s: Item) => s.extra && s.active)
                .map((s: Item) => (
                  <label className="extra-choice" key={s.id}>
                    <input
                      type="checkbox"
                      checked={draft.extras.includes(s.id)}
                      onChange={(e) =>
                        patch({
                          extras: e.target.checked
                            ? [...draft.extras, s.id]
                            : draft.extras.filter((x: string) => x !== s.id),
                          time: "",
                        })
                      }
                    />
                    <span>
                      <b>{s.name}</b>
                      <small>
                        {s.description} · +{s.duration} min
                      </small>
                    </span>
                    <strong>+{money(s.price)}</strong>
                  </label>
                ))}
            </>
          )}
          {step === 3 && (
            <>
              <label>
                Choose a date
                <input
                  type="date"
                  value={draft.date}
                  min={day()}
                  max={day(Date.now() + 90 * 86400000)}
                  onChange={(e) => patch({ date: e.target.value, time: "" })}
                />
              </label>
              <div className="slot-heading">
                <h3>Available start times</h3>
                <span>SAST · Johannesburg</span>
              </div>
              {loading ? (
                <div className="loading">
                  <RefreshCw size={20} /> Checking the wash bays…
                </div>
              ) : slots.length ? (
                <div className="slots">
                  {slots.map((s) => (
                    <button
                      key={s}
                      className={draft.time === s ? "selected" : ""}
                      onClick={() => patch({ time: s })}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : (
                <Empty title="No slots for this date">
                  Try another day or a shorter service.
                </Empty>
              )}
              <p className="small muted">
                Includes {catalog.settings.buffer} minutes between washes. Slots
                are reserved only when the server accepts your booking.
              </p>
              {user?.role === "admin" && (
                <details className="override">
                  <summary>Owner capacity override</summary>
                  <p className="small">
                    Use only when the team can accommodate an extra vehicle.
                    Opening hours still apply.
                  </p>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={draft.override || false}
                      onChange={(e) => patch({ override: e.target.checked })}
                    />{" "}
                    Allow an extra vehicle
                  </label>
                  {draft.override && (
                    <>
                      <label>
                        Start time
                        <input
                          type="time"
                          step="900"
                          value={draft.time}
                          onChange={(e) => patch({ time: e.target.value })}
                        />
                      </label>
                      <label>
                        Reason
                        <input
                          value={draft.overrideReason || ""}
                          onChange={(e) =>
                            patch({ overrideReason: e.target.value })
                          }
                        />
                      </label>
                    </>
                  )}
                </details>
              )}
            </>
          )}
          {step === 4 && (
            <>
              <div className="review-summary">
                <div>
                  <Car size={23} />
                  <span>
                    <b>{service.name}</b>
                    <small>
                      {walkin
                        ? `${draft.make} ${draft.model}`
                        : data?.vehicles.find(
                            (v: Item) => v.id === draft.vehicleId,
                          )?.registration || reschedule?.vehicle_label}
                    </small>
                  </span>
                </div>
                <div>
                  <CalendarDays size={23} />
                  <span>
                    <b>{dateLabel(`${draft.date}T12:00:00+02:00`)}</b>
                    <small>
                      {draft.time} SAST · {quote?.duration} min + buffer
                    </small>
                  </span>
                </div>
              </div>
              {!reschedule && (
                <>
                  <h3>How would you like to pay?</h3>
                  {catalog.settings.payOnArrival && (
                    <label className="payment-choice">
                      <input
                        type="radio"
                        name="method"
                        checked={draft.method === "arrival"}
                        onChange={() => patch({ method: "arrival" })}
                      />
                      <CreditCard size={20} />
                      <span>
                        <b>Pay at the wash</b>
                        <small>Payment recorded by the owner on arrival.</small>
                      </span>
                    </label>
                  )}
                  <label
                    className={
                      "payment-choice " +
                      (!catalog.onlinePayments ? "disabled" : "")
                    }
                  >
                    <input
                      type="radio"
                      name="method"
                      disabled={!catalog.onlinePayments}
                      checked={draft.method === "online"}
                      onChange={() => patch({ method: "online" })}
                    />
                    <ShieldCheck size={20} />
                    <span>
                      <b>
                        Secure online checkout{" "}
                        {catalog.paymentTest ? "· test mode" : ""}
                      </b>
                      <small>
                        {catalog.onlinePayments
                          ? `Pay securely on ${catalog.paymentProvider}’s hosted checkout.`
                          : "Available after the business connects its payment account."}
                      </small>
                    </span>
                  </label>
                  {catalog.demo && (
                    <label className="payment-choice">
                      <input
                        type="radio"
                        name="method"
                        checked={draft.method === "demo"}
                        onChange={() => patch({ method: "demo" })}
                      />
                      <Sparkles size={20} />
                      <span>
                        <b>Demo payment</b>
                        <small>
                          Simulation only. No card or money involved.
                        </small>
                      </span>
                    </label>
                  )}
                  <div className="form-grid lower">
                    <label>
                      Promotion code
                      <input
                        placeholder="Optional"
                        value={draft.promo || ""}
                        onChange={(e) =>
                          patch({ promo: e.target.value.toUpperCase() })
                        }
                      />
                    </label>
                    {(data?.balance || 0) >= catalog.settings.loyaltyTarget && (
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={draft.reward || false}
                          onChange={(e) => patch({ reward: e.target.checked })}
                        />{" "}
                        Use {catalog.settings.loyaltyTarget} stamps for one free
                        wash (extras charged separately)
                      </label>
                    )}
                  </div>
                </>
              )}
              <p className="policy">
                <ShieldCheck size={16} />
                <span>
                  Change or cancel at least {catalog.settings.cancelHours} hours
                  before your appointment.{" "}
                  {reschedule
                    ? "Your original price stays the same."
                    : "Your final price is verified by the server."}
                </span>
              </p>
            </>
          )}
          <div className="wizard-actions">
            <button
              className="secondary"
              disabled={step === 0 || busy || (!!reschedule && step === 3)}
              onClick={() => setStep((s) => s - 1)}
            >
              <ArrowLeft size={17} /> Back
            </button>
            {step < 4 ? (
              <button
                disabled={busy || (step === 3 && loading)}
                onClick={advance}
              >
                Continue <ArrowRight size={17} />
              </button>
            ) : (
              <button
                disabled={busy || (!reschedule && !quote)}
                onClick={submit}
              >
                {busy
                  ? "Confirming…"
                  : reschedule
                    ? "Confirm new time"
                    : "Confirm booking"}{" "}
                <Check size={17} />
              </button>
            )}
          </div>
        </section>
        <aside className="booking-summary">
          <span className="eyebrow">YOUR FRESH START</span>
          <div className="summary-icon">
            <Waves size={42} />
          </div>
          <h3>{service?.name}</h3>
          <p>{service?.description}</p>
          <div className="summary-line">
            <span>Standard wash</span>
            <b>{money(service?.price || 0)}</b>
          </div>
          {draft.category === "suv" && (
            <div className="summary-line">
              <span>SUV / bakkie</span>
              <b>+{money(catalog.settings.suvSurcharge)}</b>
            </div>
          )}
          {draft.extras.map((eid: string) => {
            const s = catalog.services.find((x: Item) => x.id === eid);
            return (
              <div className="summary-line" key={eid}>
                <span>{s?.name}</span>
                <b>+{money(s?.price || 0)}</b>
              </div>
            );
          })}
          {quote?.discount > 0 && (
            <div className="summary-line">
              <span>Discount</span>
              <b>−{money(quote?.discount || 0)}</b>
            </div>
          )}
          <div className="summary-total">
            <span>{reschedule ? "Original total" : "Your total"}</span>
            <strong>
              {quote ? money(reschedule?.total ?? quote.total) : "—"}
            </strong>
          </div>
          <p className="small">
            <Clock3 size={14} />{" "}
            {reschedule?.duration || quote?.duration || service?.duration}{" "}
            minutes of care
          </p>
          <p className="small muted">
            {catalog.demo
              ? "Sample prices for demonstration."
              : "Prices in South African rand."}{" "}
            No card details are stored.
          </p>
        </aside>
      </div>
    </>
  );
}
function BookingList({
  bookings,
  details,
  book,
  cancel,
  reschedule,
  review,
}: {
  bookings: Item[];
  details: (b: Item) => void;
  book: (b: Item) => void;
  cancel: (b: Item) => void;
  reschedule: (b: Item) => void;
  review: (b: Item) => void;
}) {
  const [filter, setFilter] = useState("Upcoming");
  const visible = bookings.filter(
    (b) =>
      filter === "All" ||
      (filter === "Upcoming"
        ? !["Completed", "Cancelled", "No-show", "Expired"].includes(b.status)
        : ["Completed", "Cancelled", "No-show", "Expired"].includes(b.status)),
  );
  return (
    <>
      <div className="tabs">
        {["Upcoming", "History", "All"].map((x) => (
          <button
            className={filter === x ? "active" : ""}
            onClick={() => setFilter(x)}
            key={x}
          >
            {x}
          </button>
        ))}
      </div>
      {visible.length ? (
        <div className="wash-list">
          {visible.map((b) => (
            <article className="wash-card" key={b.id}>
              <div className="wash-car">
                <Car size={35} />
              </div>
              <div className="wash-info">
                <span className="eyebrow">
                  {b.reference} · {dateLabel(b.start_at)} AT{" "}
                  {timeLabel(b.start_at)}
                </span>
                <h3>{b.service_name}</h3>
                <p>{b.vehicle_label}</p>
                <div className="badge-row">
                  <Badge
                    type={
                      b.status === "Completed" || b.status === "Ready"
                        ? "green"
                        : ""
                    }
                  >
                    {b.status}
                  </Badge>
                  <Badge>{b.payment_status}</Badge>
                  <b>{money(b.total)}</b>
                </div>
              </div>
              <div className="wash-actions">
                <button className="secondary" onClick={() => details(b)}>
                  Details <ArrowUpRight size={15} />
                </button>
                {b.status === "Booked" ? (
                  <>
                    <button
                      className="text-button"
                      onClick={() => reschedule(b)}
                    >
                      Reschedule
                    </button>
                    <button
                      className="text-button danger"
                      onClick={() => cancel(b)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button className="text-button" onClick={() => book(b)}>
                    Book again
                  </button>
                )}
                {b.status === "Completed" && (
                  <button className="text-button" onClick={() => review(b)}>
                    <Star size={14} />
                    {b.rating
                      ? `${b.rating}/5 · Edit rating`
                      : "Rate your wash"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          title={
            filter === "Upcoming"
              ? "Nothing on the schedule."
              : "No washes here yet."
          }
        >
          Your bookings will appear here. Ready for a fresh start?
        </Empty>
      )}
    </>
  );
}
function Queue({
  bookings,
  staff,
  update,
  details,
  busy,
  searchEnabled = true,
}: {
  bookings: Item[];
  staff: Item[];
  update: (b: Item, a: string, x?: Item) => void;
  details: (b: Item) => void;
  busy: boolean;
  searchEnabled?: boolean;
}) {
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All");
  const visible = bookings
    .filter(
      (b) =>
        (filter === "All" || filter === "Active"
          ? !["Cancelled", "Expired", "No-show"].includes(b.status)
          : b.status === filter) &&
        `${b.reference} ${b.vehicle_label}`
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (filter !== "Active" || b.status !== "Completed"),
    )
    .sort((a, b) => +new Date(a.start_at) - +new Date(b.start_at));
  return (
    <>
      {searchEnabled && (
        <div className="queue-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              aria-label="Search queue"
              placeholder="Search registration or reference"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter queue"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {["All", "Active", ...progress].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      )}
      {!visible.length ? (
        <Empty title="A clear wash floor.">
          Today’s bookings and walk-ins will appear here.
        </Empty>
      ) : (
        <div className="queue-grid">
          {visible.map((b) => (
            <article
              className={
                "queue-card " + (b.status === "Washing" ? "washing" : "")
              }
              key={b.id}
            >
              <div className="queue-card-top">
                <span className="eyebrow">
                  {timeLabel(b.start_at)} <span>· BAY {b.bay}</span>
                </span>
                <Badge type={b.status === "Washing" ? "green" : ""}>
                  {b.status}
                </Badge>
              </div>
              <h3>{b.vehicle_label.split(" · ")[0]}</h3>
              <span className="plate">{b.vehicle_label.split(" · ")[1]}</span>
              <p>
                {b.service_name} · {b.duration} min
              </p>
              {(b.paymentConfirmed === true || b.payment_status === "paid") && (
                <Badge type="green">Payment confirmed</Badge>
              )}
              <div className="queue-customer">
                <UserRound size={15} />
                {b.customer_name}
                <small>{b.source}</small>
              </div>
              {+new Date(b.end_at) < Date.now() &&
                !["Ready", "Completed"].includes(b.status) && (
                  <p className="overdue">
                    <Clock3 size={13} /> Past scheduled end · check with the
                    team
                  </p>
                )}
              <label className="assign-label">
                Assigned to
                <select
                  value={b.assigned_to || ""}
                  disabled={busy}
                  onChange={(e) =>
                    update(b, "assign", { staffId: e.target.value })
                  }
                >
                  <option value="" disabled>
                    Assign team member
                  </option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="queue-card-actions">
                {progress.indexOf(b.status) >= 0 &&
                progress.indexOf(b.status) < 5 ? (
                  <button
                    disabled={busy}
                    onClick={() =>
                      update(b, "status", {
                        status: progress[progress.indexOf(b.status) + 1],
                      })
                    }
                  >
                    {
                      [
                        "Check in",
                        "Start washing",
                        "Quality check",
                        "Mark ready",
                        "Complete wash",
                      ][progress.indexOf(b.status)]
                    }
                    <ArrowRight size={15} />
                  </button>
                ) : (
                  <Badge type="green">
                    <Check size={13} /> Completed
                  </Badge>
                )}
                <button
                  className="icon-button"
                  aria-label={"View " + b.reference}
                  onClick={() => details(b)}
                >
                  <ArrowUpRight size={18} />
                </button>
              </div>
              {b.status === "Booked" && +new Date(b.start_at) < Date.now() && (
                <button
                  className="text-button small"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Mark this missed appointment as a no-show?",
                      )
                    )
                      update(b, "status", { status: "No-show" });
                  }}
                >
                  Mark no-show
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
function Review({
  booking,
  submit,
}: {
  booking: Item;
  submit: (v: Item) => void;
}) {
  const [rating, setRating] = useState(booking.rating || 5);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit({
          rating,
          comment: new FormData(e.currentTarget).get("comment"),
        });
      }}
    >
      <div className="rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            aria-label={`${n} stars`}
            aria-pressed={rating === n}
            key={n}
            onClick={() => setRating(n)}
          >
            <Star fill={n <= rating ? "#b3db6b" : "none"} />
          </button>
        ))}
      </div>
      <label>
        Anything you’d like to share?
        <textarea name="comment" maxLength={500} />
      </label>
      <button>Send feedback</button>
    </form>
  );
}
function ServiceEditor({
  s,
  busy,
  save,
}: {
  s: Item;
  busy: boolean;
  save: (v: Item) => void;
}) {
  return (
    <section className="panel">
      <Badge>{s.extra ? "Optional extra" : "Core service"}</Badge>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          save({
            ...f,
            id: s.id,
            price: Math.round(Number(f.rand) * 100),
            duration: Number(f.duration),
            active: f.active === "on",
            extra: f.extra === "on",
          });
        }}
      >
        <label>
          Name
          <input name="name" defaultValue={s.name} required />
        </label>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={s.description}
            required
            maxLength={250}
          />
        </label>
        <div className="form-grid">
          <label>
            Price (R)
            <input
              name="rand"
              type="number"
              min="0"
              step="0.01"
              defaultValue={s.price / 100}
              required
            />
          </label>
          <label>
            Duration (minutes)
            <input
              name="duration"
              type="number"
              min="5"
              max="480"
              defaultValue={s.duration}
              required
            />
          </label>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            name="active"
            defaultChecked={s.active !== false}
          />{" "}
          Available for new bookings
        </label>
        {!s.id && (
          <label className="checkbox">
            <input type="checkbox" name="extra" /> Optional extra
          </label>
        )}
        <button className="secondary" disabled={busy}>
          Save service
        </button>
      </form>
    </section>
  );
}
function SettingsForm({
  settings: s,
  busy,
  save,
}: {
  settings: Item;
  busy: boolean;
  save: (v: Item) => void;
}) {
  return (
    <form
      className="two-column"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        save({
          ...f,
          closedDates: String(f.closedDates)
            .split(/[\s,]+/)
            .filter(Boolean),
          payOnArrival: f.payOnArrival === "on",
        });
      }}
    >
      <section className="panel">
        <h3>Business profile</h3>
        <label>
          Business name
          <input name="brand" defaultValue={s.brand} required />
        </label>
        <label>
          Address
          <textarea
            name="address"
            defaultValue={s.address}
            placeholder="Add a confirmed address before launch"
          />
        </label>
        <label>
          WhatsApp / support number
          <input
            name="phone"
            defaultValue={s.phone}
            placeholder="27… (international format)"
          />
        </label>
        <p className="small muted">
          WhatsApp links are customer-initiated messages, not automated
          notifications. The supplied Eastfield logo is the current visual
          brand.
        </p>
      </section>
      <section className="panel">
        <h3>Hours & capacity</h3>
        <div className="form-grid">
          {[
            ["open", "Opens (hour)", 0, 23],
            ["close", "Closes (hour)", 1, 24],
            ["capacity", "Wash bays", 1, 12],
            ["buffer", "Buffer (minutes)", 0, 60],
          ].map(([key, label, min, max]: any) => (
            <label key={key}>
              {label}
              <input
                type="number"
                name={key}
                min={min}
                max={max}
                defaultValue={s[key]}
                required
              />
            </label>
          ))}
        </div>
        <label>
          Closed dates
          <textarea
            name="closedDates"
            defaultValue={s.closedDates.join("\n")}
            placeholder="2026-12-25 (one date per line)"
          />
        </label>
        <p className="small muted">
          Hours apply every day unless listed as closed. Existing appointments
          are preserved; review them before changing hours.
        </p>
      </section>
      <section className="panel">
        <h3>Booking & rewards</h3>
        <div className="form-grid">
          {[
            ["cancelHours", "Cancellation notice (hours)", 0, 48],
            ["loyaltyTarget", "Stamps per reward", 1, 20],
            ["suvSurcharge", "SUV surcharge (cents)", 0, 100000],
          ].map(([key, label, min, max]: any) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type="number"
                min={min}
                max={max}
                defaultValue={s[key]}
                required
              />
            </label>
          ))}
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            name="payOnArrival"
            defaultChecked={s.payOnArrival}
          />{" "}
          Enable pay at the wash
        </label>
        <p className="small muted">
          VAT registration is not assumed. Tax invoicing requires a confirmed
          tax setup before launch.
        </p>
      </section>
      <section className="panel">
        <h3>Ready when you are.</h3>
        <p>
          Prices, hours and service policies are demonstration defaults. Confirm
          them with the business before accepting real bookings.
        </p>
        <button disabled={busy}>
          Save business settings <Check size={17} />
        </button>
      </section>
    </form>
  );
}
function Payments({
  data,
  run,
  confirm,
  busy,
}: {
  data: Item | null;
  run: (f: () => Promise<any>, s?: string) => Promise<any>;
  confirm: (t: string, d: string, f: () => Promise<any>) => void;
  busy: boolean;
}) {
  const [method, setMethod] = useState("cash");
  return (
    <>
      <section className="panel">
        <div className="section-heading">
          <h3>Record payment at the wash</h3>
          <select
            aria-label="Payment method"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option value="cash">Cash</option>
            <option value="external-card">External card terminal</option>
          </select>
        </div>
        {data?.bookings
          .filter(
            (b: Item) =>
              b.payment_status === "unpaid" &&
              !["Cancelled", "Expired", "No-show"].includes(b.status),
          )
          .map((b: Item) => (
            <div className="payment-row" key={b.id}>
              <div>
                <b>
                  {b.reference} · {b.customer_name}
                </b>
                <small>
                  {b.service_name} · {b.vehicle_label}
                </small>
              </div>
              <strong>{money(b.total)}</strong>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  confirm(
                    "Record this payment?",
                    `Confirm that ${money(b.total)} has been received by ${method}.`,
                    () => api("/payment/record", { id: b.id, method }),
                  )
                }
              >
                Record received
              </button>
            </div>
          ))}
      </section>
      <section className="panel lower">
        <h3>Payment ledger</h3>
        {data?.payments.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p: Item) => (
                  <tr key={p.id}>
                    <td>{p.reference}</td>
                    <td>{p.provider}</td>
                    <td>{money(p.amount)}</td>
                    <td>
                      <Badge type={p.status === "paid" ? "green" : ""}>
                        {p.status}
                      </Badge>
                    </td>
                    <td>
                      {p.status === "paid" && (
                        <button
                          className="text-button"
                          onClick={() =>
                            confirm(
                              "Request a refund?",
                              "This creates a full refund request; it does not move money.",
                              () =>
                                api("/refund", {
                                  id: p.booking_id,
                                  reason: "Owner requested full refund",
                                }),
                            )
                          }
                        >
                          Request refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No payment transactions yet.</p>
        )}
      </section>
      <section className="panel lower">
        <h3>Refund requests</h3>
        {data?.refunds.length ? (
          data.refunds.map((r: Item) => (
            <div className="payment-row" key={r.id}>
              <div>
                <b>
                  {money(r.amount)} · {r.reason}
                </b>
                <small>
                  {r.status}
                  {r.external_ref ? " · " + r.external_ref : ""}
                </small>
              </div>
              {["requested", "failed"].includes(r.status) &&
              data?.payments.find((p: Item) => p.id === r.payment_id)
                ?.provider === "yoco" ? (
                <button
                  className="secondary"
                  onClick={() =>
                    confirm(
                      "Send refund to Yoco?",
                      "The provider will return the full collected amount. Completion is confirmed by its signed webhook.",
                      () => api("/refund/send", { id: r.id }),
                    )
                  }
                >
                  Send to Yoco
                </button>
              ) : (
                r.status === "requested" && (
                  <button
                    className="secondary"
                    onClick={() => {
                      const reference = window.prompt(
                        "After returning the money in cash or the payment provider dashboard, enter the refund reference. Provider refunds must be reconciled before recording them here.",
                      );
                      if (reference)
                        run(
                          () =>
                            api("/refund/complete", { id: r.id, reference }),
                          "Refund recorded",
                        );
                    }}
                  >
                    Record returned funds
                  </button>
                )
              )}
            </div>
          ))
        ) : (
          <p className="muted">No refunds requested.</p>
        )}
      </section>
    </>
  );
}
function Reports({ data }: { data: Item | null }) {
  const [from, setFrom] = useState(day()),
    [to, setTo] = useState(day());
  const payments = (data?.payments || []).filter(
      (p: Item) =>
        p.status === "paid" && day(p.paid_at) >= from && day(p.paid_at) <= to,
    ),
    refunds = (data?.refunds || []).filter(
      (r: Item) =>
        r.status === "completed" &&
        day(r.completed_at) >= from &&
        day(r.completed_at) <= to,
    ),
    gross = payments.reduce((n: number, p: Item) => n + p.amount, 0),
    returned = refunds.reduce((n: number, r: Item) => n + r.amount, 0);
  const csv = () => {
    const cell = (v: any) =>
      '"' +
      String(v ?? "")
        .replace(/^[\s]*[=+@-]|^[\t\r\n]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const list = [
      ["type", "reference", "date_sast", "amount_zar", "method"],
      ...payments.map((p: Item) => [
        "payment",
        p.reference,
        day(p.paid_at),
        (p.amount / 100).toFixed(2),
        p.provider,
      ]),
      ...refunds.map((r: Item) => [
        "refund",
        r.external_ref,
        day(r.completed_at),
        (-r.amount / 100).toFixed(2),
        "refund",
      ]),
    ];
    const blob = new Blob(
        ["\uFEFF" + list.map((row) => row.map(cell).join(",")).join("\r\n")],
        { type: "text/csv;charset=utf-8" },
      ),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `eastfield-report-${from}-${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const closeout = () => {
    const cell = (v:any) => '"'+String(v??"").replace(/^[\s]*[=+@-]|^[\t\r\n]/,"'$&").replaceAll('"','""')+'"';
    const bookings=(data?.bookings||[]).filter((b:Item)=>day(b.start_at)===from);
    const payments=(data?.payments||[]).filter((p:Item)=>p.status==="paid"&&day(p.paid_at)===from);
    const refunds=(data?.refunds||[]).filter((r:Item)=>r.status==="completed"&&day(r.completed_at)===from);
    const lines=[
      ["section","reference","time_sast","service_or_method","status","assigned_staff","amount_zar"],
      ...bookings.map((b:Item)=>["booking",b.reference,timeLabel(b.start_at),b.service_name,`${b.status} / ${b.payment_status}`,b.assigned_name||"",(Number(b.total||0)/100).toFixed(2)]),
      ...payments.map((p:Item)=>["payment",p.reference, timeLabel(p.paid_at),p.provider,p.status,"",(p.amount/100).toFixed(2)]),
      ...refunds.map((r:Item)=>["refund",r.external_ref,day(r.completed_at),"refund",r.status,"",(-r.amount/100).toFixed(2)]),
      ["summary","","","bookings",bookings.length,"",""],
      ["summary","","","completed paid washes",bookings.filter((b:Item)=>b.status==="Completed"&&b.payment_status==="paid").length,"",""],
      ["summary","","","gross collections",payments.length,"",(payments.reduce((n:number,p:Item)=>n+p.amount,0)/100).toFixed(2)],
      ["summary","","","completed refunds",refunds.length,"",(-refunds.reduce((n:number,r:Item)=>n+r.amount,0)/100).toFixed(2)],
    ];
    const url=URL.createObjectURL(new Blob(["\uFEFF"+lines.map(row=>row.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=`eastfield-daily-closeout-${from}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return (
    <>
      <div className="report-controls">
        <label>
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <button className="secondary" onClick={csv}>
          <Download size={17} /> Export CSV
        </button>
        <button className="secondary" onClick={closeout}><Download size={17} /> Daily closeout · {from}</button>
      </div>
      <div className="metric-grid three">
        {[
          ["Gross collected", gross],
          ["Completed refunds", returned],
          ["Net collected", gross - returned],
        ].map(([label, value]) => (
          <div className="metric" key={label}>
            <span>{label}</span>
            <strong>{money(Number(value))}</strong>
          </div>
        ))}
      </div>
      <section className="panel">
        <h3>Collections by payment method</h3>
        {["cash", "external-card", "payfast", "yoco", "demo"].map((method) => {
          const n = payments
            .filter((p: Item) => p.provider === method)
            .reduce((n: number, p: Item) => n + p.amount, 0);
          return (
            <div className="bar-row" key={method}>
              <span>{method}</span>
              <div>
                <i style={{ width: `${gross ? (n / gross) * 100 : 0}%` }} />
              </div>
              <b>{money(n)}</b>
            </div>
          );
        })}
        <p className="small muted">
          Net collected = successful collections minus completed refunds in this
          date range. Cancelled or unpaid booking values are excluded. Pending
          refunds do not reduce collections until completed. Demo transactions
          are included only in the isolated demo database.
        </p>
      </section>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
