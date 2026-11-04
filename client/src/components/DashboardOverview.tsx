import { useMemo, useState } from "react";
import { ArrowRight, Clapperboard, Film, Plus, Search, Sparkles } from "lucide-react";
import "./DashboardOverview.css";

type Project = {
  id: number; title: string; prompt: string; durationSeconds: number; status: string;
  updatedAt: Date | string; previewUrl?: string | null;
};
type Props = {
  authenticated: boolean; authLoading: boolean; projects?: Project[]; projectsLoading: boolean;
  projectsError?: string; stats?: { total: number; drafts: number; activeRenders: number };
  statsLoading: boolean; statsError?: string; credits?: number; creditsLoading: boolean; creditsError?: string;
  onCreate: () => void; onExplore: () => void; onOpenProject: (id: number) => void; onSignIn: () => void;
};
const active = new Set(["queued", "generating", "assembling", "running"]);
function statusLabel(status: string) {
  if (active.has(status)) return "Rendering";
  if (status === "ready") return "Ready";
  if (status === "failed") return "Needs attention";
  return "Draft";
}
function updated(value: Date | string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
export function DashboardOverview(props: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "draft" | "rendering" | "ready">("all");
  const rows = useMemo(() => (props.projects ?? []).filter(project => {
    const matches = `${project.title} ${project.prompt}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    const matchesFilter = filter === "all" || (filter === "rendering" ? active.has(project.status) : project.status === filter);
    return matches && matchesFilter;
  }), [props.projects, query, filter]);
  const metric = (loading: boolean, value: string | number | undefined) => loading ? "…" : value ?? "—";
  return <section className="studio-dashboard" aria-labelledby="studio-dashboard-title">
    <header className="studio-dash-hero">
      <div><p className="studio-dash-eyebrow">YOUR CREATOR WORKSPACE</p><h1 id="studio-dashboard-title">Your next short, built scene by scene.</h1><p>Turn an idea or script into a storyboard. Shape timing, voice, and music before you render.</p></div>
      <div className="studio-dash-actions"><button className="studio-dash-primary" onClick={props.onCreate}><Plus size={16}/> Create a video</button><button className="studio-dash-secondary" onClick={props.onExplore}>Explore formats <ArrowRight size={15}/></button></div>
    </header>
    <div className="studio-dash-metrics" aria-label="Studio overview">
      <article><span><Film size={16}/> SAVED PROJECTS</span><strong>{props.authenticated ? metric(props.statsLoading, props.stats?.total) : "Sign in"}</strong><small>{props.authenticated ? (props.statsError ? "Count unavailable" : "Across your workspace") : "To view your library"}</small></article>
      <article><span><Clapperboard size={16}/> ACTIVE RENDERS</span><strong>{props.authenticated ? metric(props.statsLoading, props.stats?.activeRenders) : "Sign in"}</strong><small>{props.authenticated ? (props.statsError ? "Status unavailable" : "Queued or in progress") : "To view render progress"}</small></article>
      <article><span><Sparkles size={16}/> AVAILABLE CREDITS</span><strong>{props.authenticated ? metric(props.creditsLoading, props.credits) : "Sign in"}</strong><small>{props.authenticated ? (props.creditsError ? "Balance unavailable" : "Current account balance") : "Plan balance is account-specific"}</small></article>
    </div>
    <section className="studio-dash-work" aria-labelledby="studio-dash-work-title">
      <div className="studio-dash-section-head"><div><p className="studio-dash-eyebrow">YOUR WORKSPACE</p><h2 id="studio-dash-work-title">Recent work</h2><p>Pick up where you left off.</p></div><span className="studio-dash-total">{props.authenticated ? `${metric(props.statsLoading, props.stats?.total)} projects` : "Private library"}</span></div>
      <div className="studio-dash-toolbar"><div className="studio-dash-filters" aria-label="Filter projects">{(["all", "draft", "rendering", "ready"] as const).map(item => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === "all" ? "All projects" : item === "draft" ? "Drafts" : item === "rendering" ? "Rendering" : "Ready"}</button>)}</div><label className="studio-dash-search"><Search size={15}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search loaded projects" aria-label="Search loaded projects"/></label></div>
      {!props.authenticated ? <div className="studio-dash-state"><strong>{props.authLoading ? "Checking your account…" : "Sign in to see your projects."}</strong><p>Your saved storyboards, render progress, and plan balance are private to your account.</p><button onClick={props.onSignIn}>Sign in</button></div> : props.projectsLoading || props.statsLoading ? <div className="studio-dash-state" role="status">Loading your workspace…</div> : props.projectsError || props.statsError ? <div className="studio-dash-state" role="alert"><strong>Your workspace could not be fully loaded.</strong><p>{props.projectsError ?? props.statsError}</p></div> : (props.projects?.length ?? 0) === 0 ? <div className="studio-dash-state"><strong>No projects saved yet.</strong><p>Start with an idea, a full script, or a sample prompt. Your storyboards and finished shorts will appear here.</p><button onClick={props.onCreate}>Create your first video</button></div> : rows.length === 0 ? <div className="studio-dash-state"><strong>No matching projects.</strong><p>Try another search or choose a different status filter.</p></div> : <div className="studio-dash-table-wrap"><table className="studio-dash-table"><thead><tr><th>PROJECT</th><th>LAST UPDATED</th><th>RUNTIME</th><th>STATUS</th></tr></thead><tbody>{rows.map(project => <tr key={project.id}><td><button className="studio-dash-project" onClick={() => props.onOpenProject(project.id)}><span className="studio-dash-project-icon"><Film size={16}/></span><span><strong>{project.title}</strong><small>{project.prompt.slice(0, 96)}{project.prompt.length > 96 ? "…" : ""}</small></span></button></td><td data-label="Updated">{updated(project.updatedAt)}</td><td data-label="Runtime">{project.durationSeconds}s</td><td data-label="Status"><span className={`studio-dash-status status-${active.has(project.status) ? "active" : project.status}`}>{statusLabel(project.status)}</span></td></tr>)}</tbody></table></div>}
    </section>
  </section>;
}
