// Private fleet dashboard at /admin, built from Panelo UI blocks (MIT,
// https://github.com/raycanvas-ai/paneloui). Privy handles sign-in; the API decides who
// is an admin, so nothing sensitive ships in this bundle.
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { Panel, Delta, Bar } from "@/components/panelo-ui/blocks/stats/one/parts";
import { AreaChart } from "@/components/panelo-ui/blocks/stats/one/chart";
import { cn } from "@/components/panelo-ui/lib/utils";

const APP_ID = PRIVY_APP_ID;
const fmt = (n) => Math.round(n || 0).toLocaleString("en-US");
const tone = (n) => (n == null ? "text-muted-foreground" : n >= 85 ? "text-tone-green-fg" : n >= 60 ? "text-tone-orange-fg" : "text-destructive");

const COLS = [
  ["host", "Site"],
  ["days30", "Days worked"],
  ["engaged", "Engaged"],
  ["search", "Search"],
  ["visitors", "All"],
  ["visitors7d", "7d"],
  ["score", "Lightmark"],
  ["cta", "Call to action"],
  ["source", "Top source"]
];

function Label({ children, className }) {
  return <p className={cn("text-[13px] font-medium text-muted-foreground", className)}>{children}</p>;
}

function Kpi({ label, value, delta, note, accent }) {
  return (
    <Panel className="flex flex-col gap-3 p-5">
      <Label>{label}</Label>
      <div className="flex items-end justify-between gap-3">
        <p className={cn("text-[32px] leading-none font-semibold tracking-[-0.03em] tabular-nums", accent && "text-tone-blue-fg")}>{fmt(value)}</p>
        {delta != null && <Delta value={delta} />}
      </div>
      <p className="text-[12.5px] text-muted-foreground">{note}</p>
    </Panel>
  );
}

function Chip({ children, kind = "neutral" }) {
  const k = {
    neutral: "bg-foreground/[0.05] text-muted-foreground",
    warn: "bg-tone-orange-bg text-tone-orange-fg border border-tone-orange-border",
    bad: "bg-tone-violet-bg text-tone-violet-fg border border-tone-violet-border",
    good: "bg-tone-green-bg text-tone-green-fg border border-tone-green-border"
  }[kind];
  return <span className={cn("inline-flex h-6 shrink-0 items-center rounded-full px-2 text-[11.5px] font-medium whitespace-nowrap", k)}>{children}</span>;
}

function Center({ children }) {
  return (
    <div className="mx-auto mt-[18vh] max-w-sm px-4">
      <Panel className="flex flex-col items-center gap-4 p-8 text-center">{children}</Panel>
    </div>
  );
}

const btn = "inline-flex h-9 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none";

function Dashboard() {
  const { ready, authenticated, login, logout, getAccessToken, user } = usePrivy();
  const [days, setDays] = useState(30);
  const [state, setState] = useState({ status: "idle" });
  const [sort, setSort] = useState(["engaged", -1]);
  // "work": projects with 5+ commit days in 30, the default focus. "all": every live site.
  const [scope, setScope] = useState("work");

  useEffect(() => {
    if (!ready || !authenticated) return;
    let live = true;
    setState((s) => (s.status === "ok" ? { ...s, refreshing: true } : { status: "loading" }));
    (async () => {
      try {
        const token = await getAccessToken();
        const r = await fetch(`/api/admin/fleet?days=${days}`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await r.json().catch(() => ({}));
        if (live) setState(r.ok ? { status: "ok", data: body } : { status: "error", code: r.status, body });
      } catch {
        if (live) setState({ status: "error", code: 0, body: {} });
      }
    })();
    return () => { live = false; };
  }, [ready, authenticated, days]);

  const d = state.status === "ok" ? state.data : null;
  // Only sites that are live today. PostHog still remembers archived ones.
  const sites = useMemo(() => {
    if (!d) return [];
    const live = d.coverage?.live ? new Set(d.coverage.live) : null;
    return d.sites
      .filter((s) => !live || live.has(s.host))
      .map((s) => ({ ...s, source: s.sources[0]?.name || "" }));
  }, [d]);
  const rows = useMemo(() => {
    const [key, dir] = sort;
    return [...sites].sort((a, b) => {
      const x = a[key] ?? (typeof b[key] === "string" ? "" : -1);
      const y = b[key] ?? (typeof a[key] === "string" ? "" : -1);
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir || b.engaged - a.engaged || b.visitors - a.visitors;
    });
  }, [sites, sort]);

  if (!ready) return <p className="mt-[18vh] text-center text-sm text-muted-foreground">Loading…</p>;
  if (!authenticated) {
    return (
      <Center>
        <h1 className="text-xl font-semibold">Fleet admin</h1>
        <p className="text-sm text-muted-foreground">Private. Sign in to continue.</p>
        <button className={cn(btn, "bg-primary text-primary-foreground hover:bg-primary/90")} onClick={login}>Sign in</button>
      </Center>
    );
  }
  if (state.status === "error") {
    return (
      <Center>
        <h1 className="text-xl font-semibold">{state.code === 403 ? "Not an admin" : "Could not load"}</h1>
        {state.code === 403 ? (
          <p className="text-sm">This account is not on the admin list. Its id is <code className="rounded bg-muted px-1.5 py-0.5 break-all">{state.body.did || user?.id}</code></p>
        ) : (
          <p className="text-sm text-muted-foreground">{state.body.error || "Network error."}</p>
        )}
        <button className={btn} onClick={logout}>Sign out</button>
      </Center>
    );
  }
  if (!d) return <p className="mt-[18vh] text-center text-sm text-muted-foreground">Loading traffic…</p>;

  const sum = (k) => sites.reduce((t, r) => t + (r[k] || 0), 0);
  const engaged = sum("engaged"), search = sum("search"), all = sum("visitors");
  // Week over week from the daily series, when the range is long enough to compare.
  const series = d.daily.map((x) => x.visitors);
  const wk = (a, b) => series.slice(a, b).reduce((t, v) => t + v, 0);
  const n = series.length;
  const wow = n >= 15 ? (() => { const cur = wk(n - 8, n - 1), prev = wk(n - 15, n - 8); return prev ? ((cur - prev) / prev) * 100 : null; })() : null;
  const chart = d.daily.map((x) => ({ date: new Date(x.date + "T00:00:00"), value: x.visitors }));
  const top = [...sites].filter((s) => s.engaged > 0).sort((a, b) => b.engaged - a.engaged).slice(0, 8);
  const topMax = top[0]?.engaged || 1;
  const cov = d.coverage;
  const missing = cov?.missing || [];
  const reporting = cov ? cov.counts.reporting || 0 : null;
  const sources = Object.entries(sites.flatMap((s) => s.sources).reduce((m, s) => ({ ...m, [s.name]: (m[s.name] || 0) + s.visitors }), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 6);
  const srcMax = sources[0]?.[1] || 1;
  const WORKED = 5;
  const worked = rows.filter((r) => (r.days30 || 0) >= WORKED);
  const visible = scope === "work" ? worked : rows;
  // Heavily worked projects, with what that effort is getting back.
  const effort = [...sites].filter((s) => (s.days30 || 0) >= 8).sort((a, b) => b.days30 - a.days30);
  const effortMax = effort[0]?.days30 || 1;

  return (
    <div className={cn("mx-auto flex max-w-[1240px] flex-col gap-4 px-4 py-6 transition-opacity", state.refreshing && "opacity-60")}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Fleet demand</h1>
          <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <span className="size-2 rounded-full bg-tone-green-solid" />
            Live from PostHog · {new Date(d.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Date range" className="flex rounded-lg border border-border bg-card p-0.5">
            {[7, 30, 90].map((v) => (
              <button key={v} aria-pressed={v === days} onClick={() => setDays(v)}
                className={cn("h-8 rounded-md px-3 text-sm font-medium tabular-nums transition", v === days ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                {v}d
              </button>
            ))}
          </div>
          <button className={btn} onClick={logout}>Sign out</button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Engaged visitors" value={engaged} delta={wow} accent note={`Read 2+ pages or came from another site, last ${d.days} days${wow != null ? ". Badge: all visitors, this week vs last" : ""}`} />
        <Kpi label="From search" value={search} note="Arrived from Google, Bing, DuckDuckGo and similar" />
        <Kpi label="All visitors" value={all} note={`${all ? Math.round((engaged / all) * 100) : 0}% look like real people; the rest are mostly bots`} />
        <Kpi label="Sites reporting" value={reporting ?? sites.filter((s) => s.visitors > 0).length}
          note={cov ? `of ${cov.domains} live domains. ${missing.length} send nothing to PostHog` : "Sites with any visitor in this range"} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel className="flex flex-col gap-2 p-5 lg:col-span-2">
          <Label>Visitors per day, all sites</Label>
          {chart.length > 1 ? <AreaChart data={chart} label="Visitors" height={240} format={fmt} /> : <p className="text-sm text-muted-foreground">Not enough days yet.</p>}
        </Panel>
        <Panel className="flex flex-col gap-4 p-5">
          <Label>Where demand is</Label>
          <ul className="flex flex-col gap-3">
            {top.map((s) => (
              <li key={s.host} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <a href={`https://${s.host}`} target="_blank" rel="noreferrer" className="truncate hover:underline">{s.host}</a>
                  <span className="shrink-0 tabular-nums"><b className="font-semibold">{s.engaged}</b><span className="text-muted-foreground"> · {s.search} search</span></span>
                </div>
                <Bar value={(s.engaged / topMax) * 100} />
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel className="flex flex-col gap-4 p-5 lg:col-span-2">
          <div className="flex items-baseline justify-between gap-3">
            <Label>Effort vs demand</Label>
            {d.workAt && <span className="text-[12px] text-muted-foreground">commits as of {d.workAt}</span>}
          </div>
          <ul className="flex flex-col gap-3">
            {effort.map((s) => (
              <li key={s.host} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 text-sm">
                <a href={`https://${s.host}`} target="_blank" rel="noreferrer" className="truncate hover:underline">{s.host}</a>
                <span className="flex items-center gap-2 tabular-nums">
                  <span className="text-muted-foreground">{s.days30} days worked</span>
                  {!s.tracked && s.visitors === 0 ? <Chip kind="warn">no data yet</Chip>
                    : s.engaged >= 10 ? <Chip kind="good">{s.engaged} engaged</Chip>
                    : <Chip>{s.engaged} engaged</Chip>}
                </span>
                <Bar value={(s.days30 / effortMax) * 100} className="col-span-2" />
              </li>
            ))}
            {!effort.length && <li className="text-sm text-muted-foreground">No commit data loaded.</li>}
          </ul>
          <p className="text-[12px] text-muted-foreground">Projects with 8+ days of commits in the last 30. Green means the work is getting found. Fleet-wide sweeps (Dependabot, analytics, agent handoffs) are not counted.</p>
        </Panel>
        <Panel className="flex flex-col gap-4 p-5">
          <Label>Where they come from</Label>
          <ul className="flex flex-col gap-3">
            {sources.map(([name, v]) => (
              <li key={name} className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-3 text-sm"><span className="truncate">{name}</span><span className="font-semibold tabular-nums">{v}</span></div>
                <Bar value={(v / srcMax) * 100} />
              </li>
            ))}
            {!sources.length && <li className="text-sm text-muted-foreground">No referrers in this range.</li>}
          </ul>
        </Panel>

      </div>

      <div className="grid grid-cols-1 gap-4">
        <Panel className="flex flex-col gap-3 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <Label>Not feeding the dashboard</Label>
            {cov && <span className="text-[12px] text-muted-foreground">checked {cov.at}</span>}
          </div>
          {cov ? (
            <>
              <p className="text-sm">
                <b className="font-semibold">{missing.length}</b> of {cov.domains} live domains send nothing to PostHog, so their demand is invisible here.
                {cov.appsWithoutData ? <span className="text-muted-foreground"> Plus {cov.appsWithoutData} vercel.app-only apps with no data.</span> : null}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {missing.map((m) => (
                  <a key={m.name} href={`https://${m.name}`} target="_blank" rel="noreferrer" title={m.state + (m.git ? "" : ", no GitHub repo")}>
                    <Chip kind={m.state === "no snippet" ? "bad" : "warn"}>{m.name}{m.git ? "" : " ·"}</Chip>
                  </a>
                ))}
              </div>
              <p className="text-[12px] text-muted-foreground">
                <span className="text-tone-violet-fg">Violet</span>: no PostHog snippet on the page. <span className="text-tone-orange-fg">Orange</span>: snippet present but no pageviews in 30 days. A trailing dot means no GitHub repo.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No tracking audit loaded. Run tools/analytics/tracking-audit.mjs.</p>
          )}
        </Panel>
      </div>

      <Panel className="flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <Label>{scope === "work" ? "Projects you are working on" : "Every live site"}, by demand</Label>
          <div role="group" aria-label="Which sites" className="flex rounded-lg border border-border p-0.5 text-[12.5px]">
            {[["work", `Worked on (${worked.length})`], ["all", `All live (${rows.length})`]].map(([v, l]) => (
              <button key={v} aria-pressed={scope === v} onClick={() => setScope(v)}
                className={cn("h-7 rounded-md px-2.5 font-medium transition", scope === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{l}</button>
            ))}
          </div>
        </div>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                {COLS.map(([key, label], i) => (
                  <th key={key} className={cn("px-5 py-2 font-medium select-none", i > 0 && i < 7 && "text-right")}>
                    <button className="hover:text-foreground" onClick={() => setSort(([k, dir]) => [key, k === key ? -dir : key === "host" || key === "cta" || key === "source" ? 1 : -1])}>
                      {label}{sort[0] === key ? (sort[1] < 0 ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.host} className="border-b border-border/60 last:border-0 hover:bg-muted/50">
                  <td className="px-5 py-2.5"><a href={`https://${r.host}`} target="_blank" rel="noreferrer" className="hover:underline">{r.host}</a></td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{r.days30 ?? <span className="text-muted-foreground">–</span>}</td>
                  <td className="px-5 py-2.5 text-right font-semibold tabular-nums">{r.engaged}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{r.search}</td>
                  <td className="px-5 py-2.5 text-right text-muted-foreground tabular-nums">{r.visitors}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{r.visitors7d}</td>
                  <td className={cn("px-5 py-2.5 text-right tabular-nums", tone(r.score))}>{r.score ?? "–"}</td>
                  <td className="px-5 py-2.5">{r.cta ? <span>{r.cta}</span> : r.score != null ? <Chip kind="warn">none found</Chip> : <span className="text-muted-foreground">–</span>}</td>
                  <td className="px-5 py-2.5 text-muted-foreground">{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-muted-foreground">
          Worked on: 5+ days with commits in the last 30. Engaged: viewed two or more pages or arrived from another site, a rough filter for real people. Lightmark scores are a snapshot from {d.scoresAt || "an earlier scan"}.
        </p>
      </Panel>
    </div>
  );
}

const root = createRoot(document.getElementById("root"));
if (!APP_ID) {
  root.render(<p className="mt-[18vh] text-center text-sm text-muted-foreground">Admin sign-in is not configured yet.</p>);
} else {
  root.render(
    <PrivyProvider appId={APP_ID} config={{ loginMethods: ["google", "email"], appearance: { showWalletLoginFirst: false } }}>
      <Dashboard />
    </PrivyProvider>
  );
}
