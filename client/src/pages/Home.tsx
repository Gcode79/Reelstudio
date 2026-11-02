import { useMemo, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, AudioLines, Check, CheckCircle2, ChevronDown, ChevronRight,
  CircleHelp, Clapperboard, Clock3, CreditCard, Film, History, LockKeyhole, LogOut, Menu,
  Music2, Plus, ShieldCheck, Sparkles, Wand2, X,
} from "lucide-react";
import { toast } from "sonner";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { CREDIT_PACKS, FREE_TRIAL, PLANS, VISUAL_STYLES, type CreditPackKey, type PlanKey } from "@shared/billing";

const thumbnails = {
  "3d-toon": "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-1.webp",
  realistic: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-2.webp",
  claymation: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-3.webp",
  anime: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-1.webp",
  watercolor: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-3.webp",
  "stop-motion": "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-3.webp",
  cinematic: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-2.webp",
  dreamscape: "/manus-storage/async-images/XLjRxJad2m4GnHeUeYRTZz/image-1.webp",
} as const;

const projectExamples = [
  { title: "Foxfire at dusk", style: "3D Toon", duration: "00:38", status: "Sample", image: thumbnails["3d-toon"], tone: "coral" },
  { title: "A garden on Mars", style: "Realistic", duration: "00:54", status: "Sample", image: thumbnails.realistic, tone: "blue" },
  { title: "Little rain, big day", style: "Claymation", duration: "00:22", status: "Sample", image: thumbnails.claymation, tone: "yellow" },
];

type View = "studio" | "editor" | "plans" | "billing";

function formatMoney(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(cents / 100);
}

function initials(name?: string | null) {
  return (name || "R").split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join("");
}

export default function Home() {
  const { user, loading: authLoading, logout, isAuthenticated } = useAuth();
  const [view, setView] = useState<View>("studio");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [duration, setDuration] = useState(30);
  const [style, setStyle] = useState<string>("3d-toon");
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [savedShots, setSavedShots] = useState<Record<number, { prompt: string; visualStyle: string }>>({});
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const urlState = useMemo(() => new URLSearchParams(window.location.search).get("checkout"), []);
  const utils = trpc.useUtils();

  const summary = trpc.billing.summary.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
    refetchInterval: 12000,
    refetchOnWindowFocus: true,
  });
  const projects = trpc.studio.listProjects.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });
  const project = trpc.studio.getProject.useQuery(
    { projectId: selectedProjectId ?? 0 },
    { enabled: isAuthenticated && view === "editor" && Boolean(selectedProjectId), retry: false },
  );
  const history = trpc.billing.history.useQuery(undefined, {
    enabled: isAuthenticated && view === "billing",
    retry: false,
  });
  const createDraft = trpc.studio.createDraft.useMutation({
    onSuccess: async result => {
      setSelectedProjectId(result.projectId);
      setSavedShots({});
      await utils.studio.listProjects.invalidate();
      setView("editor");
      toast.success("Your scene draft is ready to refine.");
    },
    onError: error => toast.error(error.message),
  });
  const updateShot = trpc.studio.updateShot.useMutation({
    onSuccess: () => {
      void utils.studio.getProject.invalidate({ projectId: selectedProjectId ?? 0 });
      void utils.studio.listProjects.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const reorderShots = trpc.studio.reorderShots.useMutation({
    onSuccess: () => {
      void utils.studio.getProject.invalidate({ projectId: selectedProjectId ?? 0 });
      void utils.studio.listProjects.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const checkout = trpc.billing.createCheckout.useMutation({
    onMutate: variables => setCheckoutBusy(`${variables.productType}:${variables.productKey}`),
    onSuccess: ({ url }) => {
      toast.info("Opening secure Stripe Checkout in a new tab.");
      const tab = window.open(url, "_blank", "noopener,noreferrer");
      if (!tab) window.location.assign(url);
    },
    onError: error => toast.error(error.message),
    onSettled: () => setCheckoutBusy(null),
  });
  const portal = trpc.billing.createPortal.useMutation({
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener,noreferrer"),
    onError: error => toast.error(error.message),
  });

  const account = summary.data;
  const allowedStyleIds = new Set(VISUAL_STYLES.slice(0, account?.isPaid ? VISUAL_STYLES.length : FREE_TRIAL.styleCount).map(item => item.id));
  const selected = project.data;
  const shots = selected?.shots ?? [];
  const currentCredits = account?.credits ?? (isAuthenticated ? 0 : FREE_TRIAL.credits);

  function beginLogin() {
    toast.message("Sign in with Manus to save projects and start your trial.");
    startLogin();
  }

  function startCheckout(productType: "subscription" | "credit_pack", productKey: PlanKey | CreditPackKey) {
    if (!isAuthenticated) return beginLogin();
    checkout.mutate({ productType, productKey, origin: window.location.origin });
  }

  function changeView(nextView: View) {
    setView(nextView);
    setMobileNavOpen(false);
  }

  function handleCreateDraft() {
    if (!isAuthenticated) return beginLogin();
    if (prompt.trim().length < 12) {
      toast.error("Add a little more detail to your story prompt first.");
      return;
    }
    createDraft.mutate({ prompt: prompt.trim(), durationSeconds: duration, visualStyle: style });
  }

  function saveShot(shotId: number, originalPrompt: string, originalStyle: string) {
    const draft = savedShots[shotId] ?? { prompt: originalPrompt, visualStyle: originalStyle };
    if (draft.prompt.trim().length < 4) {
      toast.error("A scene prompt needs at least four characters.");
      return;
    }
    updateShot.mutate({ projectId: selectedProjectId ?? 0, shotId, prompt: draft.prompt.trim(), visualStyle: draft.visualStyle });
  }

  function moveShot(position: number, direction: -1 | 1) {
    const nextPosition = position + direction;
    if (nextPosition < 0 || nextPosition >= shots.length || !selectedProjectId) return;
    const ids = shots.map(shot => shot.id);
    [ids[position], ids[nextPosition]] = [ids[nextPosition], ids[position]];
    reorderShots.mutate({ projectId: selectedProjectId, shotIds: ids });
  }

  function checkoutBanner() {
    if (urlState === "success") return (
      <div className="notice notice-warm">
        <CheckCircle2 size={18} />
        <span><strong>Checkout complete.</strong> Credits and plan access update after Stripe confirms your payment. This page never unlocks access from the return link alone.</span>
        <button className="icon-button notice-close" aria-label="Dismiss" onClick={() => window.history.replaceState({}, "", "/")}><X size={16} /></button>
      </div>
    );
    if (urlState === "cancel") return (
      <div className="notice notice-neutral">
        <span>You returned before completing checkout. Your plan and credits are unchanged; the session may remain pending until it expires.</span>
        <button className="icon-button notice-close" aria-label="Dismiss" onClick={() => window.history.replaceState({}, "", "/")}><X size={16} /></button>
      </div>
    );
    return null;
  }

  return (
    <div className="app-shell">
      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /><i /></div>
          <div><div className="brand-name">reelcraft<span>®</span></div><div className="brand-caption">AI VIDEO STUDIO</div></div>
          <button className="icon-button mobile-close" aria-label="Close menu" onClick={() => setMobileNavOpen(false)}><X size={17} /></button>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">R</div>
          <div className="workspace-label"><strong>My workspace</strong><span>Personal studio</span></div>
          <ChevronDown size={15} />
        </div>

        <div className="nav-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          <button className={`nav-item ${view === "studio" ? "nav-active" : ""}`} onClick={() => changeView("studio")}><Clapperboard size={18} /><span>Studio</span><span className="nav-key">⌘ 1</span></button>
          <button className={`nav-item ${view === "editor" ? "nav-active" : ""}`} onClick={() => selectedProjectId ? changeView("editor") : changeView("studio")}><Film size={18} /><span>Scene editor</span></button>
          <button className={`nav-item ${view === "plans" ? "nav-active" : ""}`} onClick={() => changeView("plans")}><Sparkles size={18} /><span>Plans & credits</span></button>
          <button className={`nav-item ${view === "billing" ? "nav-active" : ""}`} onClick={() => changeView("billing")}><History size={18} /><span>Billing history</span></button>
        </nav>

        <div className="trial-card">
          <div className="trial-card-top"><span className="trial-spark"><Sparkles size={14} /></span><span>{account?.isPaid ? `${account.plan} plan` : "FREE TRIAL"}</span><span className="trial-days">{account?.isPaid ? "ACTIVE" : account?.trialActive ? "7 DAYS" : "ENDED"}</span></div>
          <div className="trial-credits"><strong>{currentCredits}</strong><span>credits left</span></div>
          <div className="credit-meter"><span style={{ width: `${Math.min(100, Math.max(0, currentCredits / (account?.isPaid ? 1000 : FREE_TRIAL.credits) * 100))}%` }} /></div>
          <div className="trial-facts"><span><Check size={12} /> {account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds}s max</span><span><Check size={12} /> {account?.styleLimit ?? FREE_TRIAL.styleCount} styles</span></div>
          <button className="trial-upgrade" onClick={() => changeView("plans")}>{account?.isPaid ? "Add credits" : "Explore plans"}<ChevronRight size={14} /></button>
        </div>

        <div className="sidebar-bottom">
          <button className="help-link" onClick={() => toast.message("Need a hand? Reach us at support@reelcraft.studio.")}><CircleHelp size={16} /> Help center</button>
          {isAuthenticated ? (
            <button className="profile-row" onClick={() => void logout()} title="Sign out">
              <span className="profile-avatar">{initials(user?.name)}</span><span className="profile-copy"><strong>{user?.name || "Creator"}</strong><small>{user?.email || "Signed in"}</small></span><LogOut size={15} />
            </button>
          ) : (
            <button className="profile-row" onClick={beginLogin}>
              <span className="profile-avatar profile-guest">R</span><span className="profile-copy"><strong>{authLoading ? "Checking account…" : "Sign in"}</strong><small>Save your creative work</small></span><ChevronRight size={15} />
            </button>
          )}
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMobileNavOpen(true)}><Menu size={19} /></button>
            <span className="breadcrumb">Workspace</span><ChevronRight size={14} /><strong>{view === "studio" ? "Studio" : view === "editor" ? "Scene editor" : view === "plans" ? "Plans & credits" : "Billing history"}</strong>
          </div>
          <div className="topbar-actions">
            <button className="credits-pill" onClick={() => changeView("plans")}><span className="credit-dot" /><strong>{currentCredits}</strong><span>credits</span><Plus size={14} /></button>
            <button className="help-circle" aria-label="Help" onClick={() => toast.message("Your free trial includes 10 credits, 3 styles, and videos up to 60 seconds.")}><CircleHelp size={17} /></button>
          </div>
        </header>

        <div className="page-content">
          {checkoutBanner()}
          {view === "studio" && (
            <>
              <section className="welcome-row">
                <div><p className="eyebrow">TUESDAY, NOVEMBER 3, 2026 <span className="eyebrow-dot" /> YOUR NEXT SHORT STARTS HERE</p><h1>Make a little <em>movie magic.</em></h1><p className="welcome-sub">Turn a spark of an idea into a short worth watching twice.</p></div>
                <div className="week-pill"><span className="week-avatars"><i>A</i><i>J</i><i>M</i></span><span>Made for creators</span><span className="pill-arrow">↗</span></div>
              </section>

              <section className="composer-card">
                <div className="composer-heading">
                  <div className="composer-icon"><Wand2 size={19} /></div>
                  <div><h2>Start with a story</h2><p>Describe the feeling, the moment, or the whole scene.</p></div>
                  <span className="beta-label">YOUR CREATIVE CANVAS</span>
                </div>
                <label className="prompt-label" htmlFor="story-prompt">YOUR VIDEO IDEA</label>
                <textarea id="story-prompt" className="story-prompt" value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={1200} placeholder="A tiny fox finds a glowing doorway hidden beneath an old forest bridge…" />
                <div className="composer-meta"><span>{prompt.length}/1200</span><span><Sparkles size={13} /> Clear details help shape each shot</span></div>
                <div className="composer-options">
                  <div className="option-stack">
                    <span className="option-heading">LENGTH</span>
                    <div className="segmented-options">
                      {[30, 60, 90, 120].map(seconds => {
                        const locked = seconds > (account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds);
                        return <button key={seconds} title={locked ? "Unlock with a paid plan" : undefined} className={`duration-option ${duration === seconds ? "selected" : ""} ${locked ? "option-locked" : ""}`} onClick={() => locked ? changeView("plans") : setDuration(seconds)}>{seconds < 60 ? `${seconds}s` : `${seconds / 60}m`}{locked && <LockKeyhole size={11} />}</button>;
                      })}
                    </div>
                    <span className="option-caption">{account?.isPaid ? "Up to 2 minutes on your plan" : "Trial videos are capped at 60 seconds"}</span>
                  </div>
                  <div className="option-stack style-stack">
                    <span className="option-heading">VISUAL STYLE <span>· {account?.styleLimit ?? FREE_TRIAL.styleCount} UNLOCKED</span></span>
                    <div className="style-picker">
                      {VISUAL_STYLES.map((item, index) => {
                        const unlocked = allowedStyleIds.has(item.id);
                        return <button key={item.id} onClick={() => unlocked ? setStyle(item.id) : changeView("plans")} className={`style-chip ${style === item.id ? "style-chip-active" : ""} ${!unlocked ? "style-chip-locked" : ""}`} title={unlocked ? item.label : "Unlock every visual style with a paid plan"}>
                          <span className={`style-dot style-dot-${index % 4}`} />{item.name}{!unlocked && <LockKeyhole size={11} />}
                        </button>;
                      })}
                    </div>
                  </div>
                </div>
                <div className="composer-footer">
                  <div className="sound-toggles">
                    <button className={`sound-toggle ${narrationEnabled ? "sound-toggle-on" : ""}`} onClick={() => setNarrationEnabled(!narrationEnabled)} aria-pressed={narrationEnabled}><AudioLines size={16} /><span><strong>Narration</strong><small>{narrationEnabled ? "On · render pending" : "Off"}</small></span><i /></button>
                    <button className={`sound-toggle ${musicEnabled ? "sound-toggle-on" : ""}`} onClick={() => setMusicEnabled(!musicEnabled)} aria-pressed={musicEnabled}><Music2 size={16} /><span><strong>Music</strong><small>{musicEnabled ? "On · render pending" : "Off"}</small></span><i /></button>
                  </div>
                  <button className="button-primary button-create" onClick={handleCreateDraft} disabled={createDraft.isPending}>
                    <span>{createDraft.isPending ? "Preparing…" : "Build my scene draft"}</span><span className="button-icon">{createDraft.isPending ? <span className="mini-spinner" /> : <ArrowDown size={16} />}</span>
                  </button>
                </div>
                <div className="composer-footnote"><ShieldCheck size={13} /> Trial limits are checked before a scene draft is saved.<span>Credit use begins when rendering is connected.</span></div>
              </section>

              <section className="recent-section">
                <div className="section-heading"><div><p className="eyebrow">YOUR STORYBOARD SHELF</p><h2>Pick up where you left off</h2></div><button className="text-action" onClick={() => changeView("editor")}>Open a draft <ArrowDown size={14} /></button></div>
                {isAuthenticated && projects.data?.length ? (
                  <div className="project-grid">
                    {projects.data.slice(0, 3).map((item, index) => <button className="project-card" key={item.id} onClick={() => { setSelectedProjectId(item.id); setView("editor"); }}>
                      <div className={`project-thumb project-tone-${["coral", "blue", "yellow"][index % 3]}`}><img src={item.previewUrl || [thumbnails["3d-toon"], thumbnails.realistic, thumbnails.claymation][index % 3]} alt="" /><span className="project-play"><Clapperboard size={16} /></span><span className={`project-status ${item.status === "ready" ? "status-ready" : "status-draft"}`}>{item.status}</span></div>
                      <div className="project-card-meta"><div><strong>{item.title}</strong><span>{item.durationSeconds}s · {new Date(item.updatedAt).toLocaleDateString()}</span></div><ChevronRight size={17} /></div>
                    </button>)}
                  </div>
                ) : (
                  <div className="project-grid">
                    {projectExamples.map(item => <button className="project-card" key={item.title} onClick={() => { setPrompt(item.title === "Foxfire at dusk" ? "A tiny orange fox finds a glowing doorway beneath an old forest bridge at sunset." : item.title === "A garden on Mars" ? "An astronaut discovers a small blue flower blooming on the red planet." : "A little bird opens an umbrella in a miniature rooftop garden during a summer shower."); setStyle(item.style === "3D Toon" ? "3d-toon" : item.style === "Realistic" ? "realistic" : "claymation"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                      <div className={`project-thumb project-tone-${item.tone}`}><img src={item.image} alt={`Sample ${item.style} animation`} /><span className="project-play"><span className="play-triangle" /></span><span className={`project-status ${item.status === "Ready" ? "status-ready" : "status-draft"}`}>{item.status}</span><span className="project-duration">{item.duration}</span></div>
                      <div className="project-card-meta"><div><strong>{item.title}</strong><span>{item.style} <span className="meta-separator">·</span> Sample scene</span></div><ChevronRight size={17} /></div>
                    </button>)}
                  </div>
                )}
              </section>

              <section className="bottom-callout"><div className="callout-star"><Sparkles size={18} /></div><div><strong>Ready for longer stories?</strong><span>Unlock 2-minute shorts and all 8 visual styles.</span></div><button className="button-outline" onClick={() => changeView("plans")}>Compare plans <ChevronRight size={15} /></button></section>
            </>
          )}

          {view === "editor" && (
            <section className="editor-page">
              <div className="editor-titlebar"><button className="back-link" onClick={() => changeView("studio")}><ArrowLeft size={16} /> Back to Studio</button><div className="editor-title"><div><p className="eyebrow">SCENE EDITOR <span className="eyebrow-dot" /> {selected?.status ?? "DRAFT"}</p><h1>{selected?.title ?? "Choose a scene draft"}</h1></div><div className="editor-actions"><span className="autosave-label"><CheckCircle2 size={14} /> {updateShot.isPending || reorderShots.isPending ? "Saving…" : "All changes saved"}</span><button className="button-primary" onClick={() => changeView("plans")}><Sparkles size={15} /> Plans & credits</button></div></div></div>
              {!selectedProjectId ? (
                <div className="empty-editor"><div className="empty-film"><Film size={26} /></div><h2>Choose a storyboard to edit</h2><p>Open a saved draft from your Studio shelf, or start a new story.</p><button className="button-primary" onClick={() => changeView("studio")}>Start in Studio <ChevronRight size={15} /></button></div>
              ) : project.isLoading ? (
                <div className="loading-panel"><span className="mini-spinner" /> Loading your shots…</div>
              ) : project.error ? (
                <div className="empty-editor"><h2>This draft isn't available</h2><p>{project.error.message}</p><button className="button-primary" onClick={() => changeView("studio")}>Return to Studio</button></div>
              ) : (
                <>
                  <div className="editor-workspace">
                    <div className="story-preview">
                      <div className="preview-frame"><img src={thumbnails[(shots[0]?.visualStyle ?? style) as keyof typeof thumbnails] || thumbnails["3d-toon"]} alt="Selected scene preview" /><div className="preview-gradient" /><div className="preview-overlay-top"><span className="preview-label"><span className="live-dot" /> STORYBOARD PREVIEW</span><button className="icon-button preview-more" onClick={() => toast.message("Your shot order and scene prompts are saved to this draft.")}><CircleHelp size={17} /></button></div><div className="preview-caption"><span>{selected?.title}</span><small>{selected?.durationSeconds}s · Vertical short</small></div><div className="preview-play-button"><span className="play-triangle" /></div></div>
                      <div className="timeline-header"><div><strong>SHOT SEQUENCE</strong><span>{shots.length} scenes <i>·</i> drag with arrows to reorder</span></div><span className="timeline-total">{selected?.durationSeconds}s total</span></div>
                      <div className="shot-sequence">
                        {shots.map((shot, index) => <div className="shot-timeline-card" key={shot.id}><div className="shot-timeline-thumb"><img src={thumbnails[shot.visualStyle as keyof typeof thumbnails] || thumbnails["3d-toon"]} alt="" /><span>{String(index + 1).padStart(2, "0")}</span></div><div className="shot-timeline-copy"><strong>{["Opening frame", "The moment", "Closing beat"][index] ?? `Scene ${index + 1}`}</strong><small>{shot.durationSeconds}s · {VISUAL_STYLES.find(item => item.id === shot.visualStyle)?.name ?? shot.visualStyle}</small></div><div className="reorder-controls"><button className="icon-button mini-icon" disabled={index === 0 || reorderShots.isPending} onClick={() => moveShot(index, -1)} aria-label="Move shot up"><ArrowUp size={14} /></button><button className="icon-button mini-icon" disabled={index === shots.length - 1 || reorderShots.isPending} onClick={() => moveShot(index, 1)} aria-label="Move shot down"><ArrowDown size={14} /></button></div></div>)}
                      </div>
                    </div>
                    <div className="shot-inspector"><div className="inspector-heading"><div><p className="eyebrow">SHOT CONTROLS</p><h2>Shape the scene</h2></div><span className="controls-tag">PROMPT + STYLE</span></div>
                      {shots.map((shot, index) => {
                        const value = savedShots[shot.id] ?? { prompt: shot.prompt, visualStyle: shot.visualStyle };
                        return <article className="shot-edit-card" key={shot.id}>
                          <div className="shot-edit-head"><div className="shot-number">{String(index + 1).padStart(2, "0")}</div><div><strong>{["Opening frame", "The moment", "Closing beat"][index] ?? `Scene ${index + 1}`}</strong><span>{shot.durationSeconds} seconds</span></div><button className="icon-button mini-icon" title={index === 0 ? "Move down" : "Move up"} onClick={() => moveShot(index, index === 0 ? 1 : -1)}>{index === 0 ? <ArrowDown size={14} /> : <ArrowUp size={14} />}</button></div>
                          <label className="inspector-label" htmlFor={`shot-prompt-${shot.id}`}>SCENE PROMPT</label>
                          <textarea id={`shot-prompt-${shot.id}`} className="shot-prompt-input" value={value.prompt} onChange={event => setSavedShots(previous => ({ ...previous, [shot.id]: { ...value, prompt: event.target.value } }))} maxLength={1200} />
                          <label className="inspector-label" htmlFor={`shot-style-${shot.id}`}>VISUAL STYLE</label>
                          <div className="select-wrap"><select id={`shot-style-${shot.id}`} className="shot-style-select" value={value.visualStyle} onChange={event => setSavedShots(previous => ({ ...previous, [shot.id]: { ...value, visualStyle: event.target.value } }))}>{VISUAL_STYLES.map(item => <option key={item.id} value={item.id} disabled={!allowedStyleIds.has(item.id)}>{item.name}{allowedStyleIds.has(item.id) ? "" : " · upgrade"}</option>)}</select><ChevronDown size={15} /></div>
                          <div className="shot-edit-footer"><span>{value.prompt.length}/1200</span><button className="button-small" onClick={() => saveShot(shot.id, shot.prompt, shot.visualStyle)} disabled={updateShot.isPending || (value.prompt === shot.prompt && value.visualStyle === shot.visualStyle)}>{updateShot.isPending ? "Saving…" : "Save scene"}</button></div>
                        </article>;
                      })}
                      <div className="inspector-note"><LockKeyhole size={14} /><span>Trial access: 60 seconds max, 3 styles, 10 credits.</span><button onClick={() => changeView("plans")}>Upgrade</button></div>
                    </div>
                  </div>
                  <div className="editor-sound-row"><div className="sound-row-icon"><Music2 size={17} /></div><div><strong>Sound setup · preview only</strong><span>Narration and music generation are not connected yet.</span></div><button className="sound-edit-link" onClick={() => changeView("studio")}>Adjust options <ChevronRight size={14} /></button></div>
                  <p className="render-notice"><ShieldCheck size={14} /> This version saves editable storyboards; video rendering and audio generation are the next integration step.</p>
                </>
              )}
            </section>
          )}

          {view === "plans" && (
            <section className="plans-page">
              <div className="plans-intro"><p className="eyebrow">A LITTLE ROOM TO MAKE MORE</p><h1>Find your <em>creative pace.</em></h1><p>Every new account gets one 7-day trial: 10 credits, three styles, and videos up to 60 seconds. Select a plan during that window to begin billing when the trial ends; after it expires, subscriptions start immediately. This version saves storyboards; video and audio rendering are still being connected.</p></div>
              <div className="current-plan-banner"><div className="current-plan-icon"><Sparkles size={17} /></div><div><strong>{account?.isPaid ? `${String(account.plan).toUpperCase()} PLAN` : account?.trialActive ? "YOUR 7-DAY FREE TRIAL" : "YOUR TRIAL HAS ENDED"}</strong><span>{account?.isPaid ? `${account.credits} credits available · Full 2-minute access` : `${currentCredits} credits · ${FREE_TRIAL.styleCount} styles · up to ${FREE_TRIAL.maxDurationSeconds} seconds`}</span></div><button className="button-outline" onClick={() => { if (account?.isPaid) portal.mutate({ origin: window.location.origin }); else changeView("studio"); }}>{account?.isPaid ? "Manage plan" : "Back to Studio"}<ChevronRight size={14} /></button></div>
              <div className="plan-grid">
                {(Object.values(PLANS) as (typeof PLANS)[PlanKey][]).map(plan => <article className={`plan-card ${plan.key === "pro" ? "plan-featured" : ""}`} key={plan.key}>
                  {plan.key === "pro" && <div className="plan-ribbon">MOST LOVED</div>}
                  <div className="plan-card-top"><div><span className={`plan-icon plan-icon-${plan.key}`}><Sparkles size={17} /></span><h2>{plan.name}</h2></div>{plan.key === "pro" && <span className="plan-star">✳</span>}</div>
                  <p className="plan-description">{plan.description}</p>
                  <div className="plan-price"><strong>{formatMoney(plan.priceCents)}</strong><span>/ month</span></div>
                  <div className="plan-credit-line"><span className="coin-icon">✦</span><strong>{plan.credits.toLocaleString()}</strong><span>generation credits / month</span></div>
                  <ul className="plan-includes"><li><Check size={15} /> Up to 2-minute shorts</li><li><Check size={15} /> All {VISUAL_STYLES.length} visual styles</li><li><Check size={15} /> Credits granted after successful payment</li><li><Check size={15} /> One 7-day free trial per account</li></ul>
                  <button className={`plan-cta ${plan.key === "pro" ? "plan-cta-featured" : ""}`} onClick={() => startCheckout("subscription", plan.key)} disabled={checkoutBusy === `subscription:${plan.key}`}>
                    {checkoutBusy === `subscription:${plan.key}` ? "Preparing secure checkout…" : account?.plan === plan.key && account?.isPaid ? "Current plan" : `Choose ${plan.name}`}<ChevronRight size={16} />
                  </button>
                  <p className="plan-footnote">Cancel any time · Stripe-secured checkout</p>
                </article>)}
              </div>
              <section className="credit-packs-section"><div className="section-heading"><div><p className="eyebrow">WHEN THE STORY KEEPS GOING</p><h2>Top up your credits</h2></div><span className="one-time-label">ONE-TIME PURCHASE</span></div>
                <div className="credit-pack-grid">{(Object.values(CREDIT_PACKS) as (typeof CREDIT_PACKS)[CreditPackKey][]).map(pack => <article className="credit-pack-card" key={pack.key}><div className="pack-icon"><Sparkles size={16} /></div><div className="pack-copy"><strong>{pack.name}</strong><span>{pack.credits} credits</span></div><div className="pack-price">{formatMoney(pack.priceCents)}</div><button className="pack-buy" aria-label={`Buy ${pack.name}`} onClick={() => startCheckout("credit_pack", pack.key)} disabled={checkoutBusy === `credit_pack:${pack.key}`}>{checkoutBusy === `credit_pack:${pack.key}` ? "…" : <Plus size={17} />}</button></article>)}</div>
              </section>
              <div className="billing-fineprint"><ShieldCheck size={15} /><span>Credits are added only after Stripe confirms payment. Your return link never unlocks access by itself. Promotion codes are available at checkout.</span></div>
            </section>
          )}

          {view === "billing" && (
            <section className="billing-page"><div className="billing-intro"><p className="eyebrow">YOUR ACCOUNT, AT A GLANCE</p><h1>Billing & <em>receipts.</em></h1><p>Your purchases and plan status stay together in one place.</p></div>
              <div className="billing-summary-card"><div className="billing-summary-main"><div className="billing-summary-icon"><CreditCard size={19} /></div><div><span>YOUR CURRENT PLAN</span><strong>{account?.isPaid ? String(account.plan).toUpperCase() : account?.trialActive ? "FREE TRIAL" : "NO ACTIVE PLAN"}</strong><small>{account?.isPaid ? `${account.credits} credits available` : `${currentCredits} credits · ${FREE_TRIAL.maxDurationSeconds}s video cap · ${FREE_TRIAL.styleCount} styles`}</small></div></div><div className="billing-summary-actions">{account?.isPaid && <button className="button-outline" onClick={() => portal.mutate({ origin: window.location.origin })} disabled={portal.isPending}>{portal.isPending ? "Opening…" : "Manage subscription"}</button>}<button className="button-primary" onClick={() => changeView("plans")}>View plans <ChevronRight size={14} /></button></div></div>
              <div className="history-panel"><div className="history-heading"><div><p className="eyebrow">PAYMENTS</p><h2>Purchase history</h2></div><span className="history-count">{history.data?.length ?? 0} records</span></div>
                {!isAuthenticated ? <div className="history-empty"><History size={24} /><strong>Sign in to view receipts</strong><button className="button-primary" onClick={beginLogin}>Sign in</button></div> : history.isLoading ? <div className="history-empty"><span className="mini-spinner" />Loading purchase history…</div> : history.error ? <div className="history-empty">{history.error.message}</div> : history.data?.length ? <div className="history-table-wrap"><table className="history-table"><thead><tr><th>ITEM</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>{history.data.map(entry => <tr key={entry.id}><td><span className="purchase-icon"><CreditCard size={15} /></span><strong>{entry.productName}</strong></td><td>{new Date(entry.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td><td>{formatMoney(entry.amountTotal)}</td><td><span className={`history-status history-${entry.status}`}><span />{entry.status}</span></td></tr>)}</tbody></table></div> : <div className="history-empty"><div className="history-empty-mark"><History size={22} /></div><strong>No purchases yet</strong><span>When you choose a plan or add credits, the receipt will appear here.</span><button className="text-action" onClick={() => changeView("plans")}>Explore plans <ChevronRight size={14} /></button></div>}
              </div>
              <div className="billing-security-note"><ShieldCheck size={16} /><span>Payments are processed by Stripe. Reelcraft never stores card numbers or security codes.</span><button onClick={() => toast.message("Payment details and invoices are available in Stripe's secure billing portal.")}>Learn more</button></div>
            </section>
          )}

          <footer className="page-footer"><span>© 2026 Reelcraft Studio</span><span>Made for stories still taking shape <span className="footer-spark">✳</span></span><button onClick={() => toast.message("Support: support@reelcraft.studio")}>Support</button></footer>
        </div>
      </main>
    </div>
  );
}
