import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, AudioLines, Captions, Check, CheckCircle2, ChevronDown, ChevronRight,
  CircleHelp, Clapperboard, Clock3, CreditCard, Film, History, LockKeyhole, LogOut, Menu,
  Lightbulb, Music2, Plus, ShieldCheck, Sparkles, Wand2, X, Sun, Moon,
} from "lucide-react";
import { toast } from "sonner";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { CREDIT_PACKS, FREE_TRIAL, PLANS, VISUAL_STYLES, type CreditPackKey, type PlanKey } from "@shared/billing";
import { rebalanceShotDurations } from "@shared/editing";
import IdeaLab, { type IdeaLabIdea } from "@/components/IdeaLab";
import { RenderPanel } from "@/components/RenderPanel";
import { estimateNarrationDurationSeconds, MUSIC_STYLES, NARRATION_VOICES } from "@shared/billing";
import { DashboardOverview } from "@/components/DashboardOverview";
import { useTheme } from "@/contexts/ThemeContext";
import { WorkflowJourney } from "@/components/WorkflowJourney";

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

type View = "studio" | "editor" | "ideas" | "plans" | "billing";

type EditorSettingsDraft = {
  transitionStyle: "cut" | "crossfade";
  captionsEnabled: boolean;
  narrationVolume: number;
  musicVolume: number;
};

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
  const [narrationScript, setNarrationScript] = useState("");
  const [narrationVoice, setNarrationVoice] = useState<(typeof NARRATION_VOICES)[number]>(NARRATION_VOICES[0]);
  const [musicStyle, setMusicStyle] = useState<string>(MUSIC_STYLES[0].id);
  const [musicPrompt, setMusicPrompt] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [savedShots, setSavedShots] = useState<Record<number, { prompt: string; visualStyle: string }>>({});
  const [durationEdit, setDurationEdit] = useState<{ shotId: number; seconds: number } | null>(null);
  const [editorSettingsDraft, setEditorSettingsDraft] = useState<EditorSettingsDraft | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const urlState = useMemo(() => new URLSearchParams(window.location.search).get("checkout"), []);
  const { theme, toggleTheme } = useTheme();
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
  const dashboardStats = trpc.studio.dashboardStats.useQuery(undefined, { enabled: isAuthenticated && view === "studio", retry: false, refetchInterval: 12000, refetchOnWindowFocus: true });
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
      void utils.rendering.quote.invalidate({ projectId: selectedProjectId ?? 0 });
    },
    onError: error => toast.error(error.message),
  });
  const reorderShots = trpc.studio.reorderShots.useMutation({
    onSuccess: () => {
      void utils.studio.getProject.invalidate({ projectId: selectedProjectId ?? 0 });
      void utils.studio.listProjects.invalidate();
      void utils.rendering.quote.invalidate({ projectId: selectedProjectId ?? 0 });
    },
    onError: error => toast.error(error.message),
  });
  const setShotDuration = trpc.studio.setShotDuration.useMutation({
    onSuccess: async result => {
      setDurationEdit(null);
      await Promise.all([
        utils.studio.getProject.invalidate({ projectId: selectedProjectId ?? 0 }),
        utils.studio.listProjects.invalidate(),
        utils.rendering.quote.invalidate({ projectId: selectedProjectId ?? 0 }),
      ]);
      toast.success(`Timing saved · ${result.shots.reduce((sum, shot) => sum + shot.durationSeconds, 0)} seconds total.`);
    },
    onError: error => toast.error(error.message),
  });
  const updateEditSettings = trpc.studio.updateEditSettings.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.studio.getProject.invalidate({ projectId: selectedProjectId ?? 0 }),
        utils.rendering.quote.invalidate({ projectId: selectedProjectId ?? 0 }),
      ]);
      toast.success("Edit settings saved for the next render.");
    },
    onError: error => toast.error(error.message),
  });
  const draftScript = trpc.ideation.draftScript.useMutation({
    onSuccess: result => {
      setNarrationScript(result.script);
      toast.success(`Script drafted · about ${result.durationSeconds} seconds. Review it before building the scene.`);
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
  const projectLocked = Boolean(selected && ["queued", "generating", "assembling"].includes(selected.status));
  useEffect(() => {
    if (!selected) return;
    setDurationEdit(null);
    setEditorSettingsDraft({
      transitionStyle: selected.transitionStyle ?? "cut",
      captionsEnabled: Boolean(selected.captionsEnabled),
      narrationVolume: selected.narrationVolume ?? 100,
      musicVolume: selected.musicVolume ?? 20,
    });
  }, [selected?.id, selected?.updatedAt]);
  const timelinePreview = useMemo(() => {
    if (!selected || !durationEdit) return shots;
    try {
      return rebalanceShotDurations(shots, durationEdit.shotId, durationEdit.seconds, selected.durationSeconds);
    } catch {
      return shots;
    }
  }, [durationEdit, selected?.durationSeconds, shots]);
  const currentEditSettings: EditorSettingsDraft | null = selected ? editorSettingsDraft ?? {
    transitionStyle: selected.transitionStyle ?? "cut",
    captionsEnabled: Boolean(selected.captionsEnabled),
    narrationVolume: selected.narrationVolume ?? 100,
    musicVolume: selected.musicVolume ?? 20,
  } : null;
  const editSettingsDirty = Boolean(selected && currentEditSettings && (
    currentEditSettings.transitionStyle !== (selected.transitionStyle ?? "cut")
    || currentEditSettings.captionsEnabled !== Boolean(selected.captionsEnabled)
    || currentEditSettings.narrationVolume !== (selected.narrationVolume ?? 100)
    || currentEditSettings.musicVolume !== (selected.musicVolume ?? 20)
  ));
  const shotDraftDirty = shots.some(shot => {
    const draft = savedShots[shot.id];
    return Boolean(draft && (draft.prompt !== shot.prompt || draft.visualStyle !== shot.visualStyle));
  });
  const timingDraftDirty = Boolean(durationEdit && shots.find(shot => shot.id === durationEdit.shotId)?.durationSeconds !== durationEdit.seconds);
  const editorSaving = updateShot.isPending || reorderShots.isPending || setShotDuration.isPending || updateEditSettings.isPending;
  const editorHasUnsavedChanges = shotDraftDirty || timingDraftDirty || editSettingsDirty;
  const currentCredits = account?.credits;
  const scriptWordCount = narrationScript.trim().split(/\s+/).filter(Boolean).length;
  const scriptDurationSeconds = narrationEnabled && scriptWordCount ? estimateNarrationDurationSeconds(narrationScript) : 0;
  const currentCreditAllowance = account?.isPaid && PLANS[account.plan as PlanKey] ? PLANS[account.plan as PlanKey].credits : FREE_TRIAL.credits;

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

  function startFromDashboard() {
    changeView("studio");
    window.setTimeout(() => {
      const promptField = document.getElementById("story-prompt") as HTMLTextAreaElement | null;
      promptField?.scrollIntoView({ behavior: "smooth", block: "center" });
      promptField?.focus({ preventScroll: true });
    }, 120);
  }

  function handleCreateDraft() {
    if (!isAuthenticated) return beginLogin();
    if (prompt.trim().length < 12) {
      toast.error("Add a little more detail to your story prompt first.");
      return;
    }
    if (narrationEnabled && !narrationScript.trim()) {
      toast.error("Add or draft the narration script first, or switch narration off. Reelcraft keeps the complete script verbatim.");
      return;
    }
    const targetDurationSeconds = scriptDurationSeconds || duration;
    const maxDuration = account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds;
    if (targetDurationSeconds > maxDuration) {
      toast.error(`This script is about ${targetDurationSeconds} seconds, above your ${maxDuration}-second plan limit. Shorten it or upgrade; the script will not be truncated.`);
      changeView("plans");
      return;
    }
    createDraft.mutate({
      prompt: prompt.trim(),
      durationSeconds: targetDurationSeconds,
      visualStyle: style,
      narrationEnabled,
      narrationScript: narrationScript.trim(),
      narrationVoice,
      musicEnabled,
      musicStyle,
      musicPrompt: musicPrompt.trim(),
      transitionStyle: "cut",
      captionsEnabled: narrationEnabled && Boolean(narrationScript.trim()),
      narrationVolume: 100,
      musicVolume: 20,
    });
  }

  function useIdea(idea: IdeaLabIdea) {
    const storyBrief = [
      idea.title,
      `Opening hook: ${idea.hook}`,
      ...idea.outline.map((beat, index) => `Beat ${index + 1}: ${beat}`),
      `Payoff: ${idea.payoff}`,
      `Call to action: ${idea.cta}`,
    ].join("\n");
    setPrompt(storyBrief.slice(0, 1200));
    setStyle(idea.visualStyle);
    changeView("studio");
    toast.success("Idea added to your story brief. Edit it before creating a storyboard.");
  }

  function saveShot(shotId: number, originalPrompt: string, originalStyle: string) {
    if (projectLocked) return;
    const draft = savedShots[shotId] ?? { prompt: originalPrompt, visualStyle: originalStyle };
    if (draft.prompt.trim().length < 4) {
      toast.error("A scene prompt needs at least four characters.");
      return;
    }
    updateShot.mutate({ projectId: selectedProjectId ?? 0, shotId, prompt: draft.prompt.trim(), visualStyle: draft.visualStyle });
  }

  function moveShot(position: number, direction: -1 | 1) {
    if (projectLocked) return;
    const nextPosition = position + direction;
    if (nextPosition < 0 || nextPosition >= shots.length || !selectedProjectId) return;
    const ids = shots.map(shot => shot.id);
    [ids[position], ids[nextPosition]] = [ids[nextPosition], ids[position]];
    reorderShots.mutate({ projectId: selectedProjectId, shotIds: ids });
  }

  function saveShotTiming(shotId: number) {
    if (!selectedProjectId || projectLocked || durationEdit?.shotId !== shotId) return;
    setShotDuration.mutate({ projectId: selectedProjectId, shotId, durationSeconds: durationEdit.seconds });
  }

  function saveEditSettings() {
    if (!selectedProjectId || projectLocked || !currentEditSettings) return;
    updateEditSettings.mutate({ projectId: selectedProjectId, ...currentEditSettings });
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
          <img className="brand-mark-image" src="/brand/reelcraft-mark.svg" alt="" width="36" height="36" />
          <div><div className="brand-name">reelcraft</div><div className="brand-caption">AI VIDEO STUDIO</div></div>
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
          <button className={`nav-item ${view === "ideas" ? "nav-active" : ""}`} onClick={() => changeView("ideas")}><Lightbulb size={18} /><span>Brainstorm Lab</span></button>
          <button className={`nav-item ${view === "plans" ? "nav-active" : ""}`} onClick={() => changeView("plans")}><Sparkles size={18} /><span>Plans & credits</span></button>
          <button className={`nav-item ${view === "billing" ? "nav-active" : ""}`} onClick={() => changeView("billing")}><History size={18} /><span>Billing history</span></button>
        </nav>

        <div className="trial-card">
          {isAuthenticated ? <>
            <div className="trial-card-top"><span className="trial-spark"><Sparkles size={14} /></span><span>{account ? (account.isPaid ? `${account.plan} plan` : "FREE TRIAL") : "ACCOUNT"}</span><span className="trial-days">{account ? (account.isPaid ? "ACTIVE" : account.trialActive ? "7 DAYS" : "ENDED") : "LOADING"}</span></div>
            <div className="trial-credits"><strong>{currentCredits ?? "…"}</strong><span>credits left</span></div>
            {account && <><div className="credit-meter"><span style={{ width: `${Math.min(100, Math.max(0, (currentCredits ?? 0) / currentCreditAllowance * 100))}%` }} /></div><div className="trial-facts"><span><Check size={12} /> {account.maxDurationSeconds}s max</span><span><Check size={12} /> {account.styleLimit} styles</span></div></>}
            <button className="trial-upgrade" onClick={() => changeView("plans")}>{account?.isPaid ? "Add credits" : "Explore plans"}<ChevronRight size={14} /></button>
          </> : <><strong>Account credits</strong><p>Sign in to view your plan and credit balance.</p><button className="trial-upgrade" onClick={beginLogin}>Sign in <ChevronRight size={14}/></button></>}
        </div>

        <div className="sidebar-bottom">
          <button className="help-link" onClick={() => toast.message("Support contact details will be published here before launch.")}><CircleHelp size={16} /> Help center</button>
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
            <span className="breadcrumb">Workspace</span><ChevronRight size={14} /><strong>{view === "studio" ? "Studio" : view === "editor" ? "Scene editor" : view === "ideas" ? "Brainstorm Lab" : view === "plans" ? "Plans & credits" : "Billing history"}</strong>
          </div>
          <div className="topbar-actions">
            <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>{theme === "dark" ? <Sun size={16}/> : <Moon size={16}/>}<span>{theme === "dark" ? "Light" : "Dark"} mode</span></button>
            {isAuthenticated && <button className="credits-pill" onClick={() => changeView("plans")}><span className="credit-dot" /><strong>{currentCredits ?? "…"}</strong><span>credits</span><Plus size={14} /></button>}
            <button className="help-circle" aria-label="Help" onClick={() => toast.message("Your plan limits and credit balance are shown after sign-in.")}><CircleHelp size={17} /></button>
          </div>
        </header>

        <div className="page-content">
          {checkoutBanner()}
          {(view === "studio" || view === "editor") && <WorkflowJourney current={view === "studio" ? "Brief" : selected?.status === "ready" ? "Export" : projectLocked ? "Render" : "Storyboard"} />}
          {view === "studio" && (
            <>
              <DashboardOverview authenticated={isAuthenticated} authLoading={authLoading} projects={projects.data} projectsLoading={projects.isLoading} projectsError={projects.error?.message} stats={dashboardStats.data} statsLoading={dashboardStats.isLoading} statsError={dashboardStats.error?.message} credits={account?.credits} creditsLoading={summary.isLoading} creditsError={summary.error?.message} onCreate={startFromDashboard} onExplore={() => changeView("ideas")} onOpenProject={id => { setSelectedProjectId(id); changeView("editor"); }} onSignIn={beginLogin} />

              <section className="composer-card">
                <div className="composer-heading">
                  <div className="composer-icon"><Wand2 size={19} /></div>
                  <div><h2>Start with a story</h2><p>Describe the feeling, the moment, or the whole scene.</p></div>
                  <span className="beta-label">YOUR CREATIVE CANVAS</span>
                </div>
                <label className="prompt-label" htmlFor="story-prompt">YOUR VIDEO IDEA</label>
                <textarea id="story-prompt" className="story-prompt" value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={1200} placeholder="A tiny fox finds a glowing doorway hidden beneath an old forest bridge…" />
                <div className="composer-meta"><span>{prompt.length}/1200</span><span><Sparkles size={13} /> Clear details help shape each shot</span></div>
                <div className="script-entry">
                  <div className="script-entry-heading"><div><label htmlFor="narration-script">NARRATION SCRIPT <span>· OPTIONAL, USED VERBATIM</span></label><small>At roughly 150 words per minute, your script sets the short's target runtime.</small><small>Your story prompt is sent to Google Gemini for drafting; usage may be billable to the configured API account.</small></div><button className="button-small" type="button" disabled={draftScript.isPending || prompt.trim().length < 12} onClick={() => { if (!isAuthenticated) return beginLogin(); draftScript.mutate({ prompt: prompt.trim(), targetDurationSeconds: Math.min(duration, account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds) }); }}>{draftScript.isPending ? "Drafting…" : "Draft from idea"}</button></div>
                  <textarea id="narration-script" className="narration-script-input" value={narrationScript} onChange={event => setNarrationScript(event.target.value)} maxLength={5000} placeholder="Paste your complete narration, or draft a first pass from your idea. Reelcraft will keep the whole script—never cut it off to fit a plan." />
                  <div className="script-entry-meta"><span>{scriptWordCount} words · {narrationEnabled && scriptWordCount ? `about ${scriptDurationSeconds} seconds` : "turn Narration on to use this as the video timing"}</span><span>Full script is preserved. Longer scripts may need a higher plan.</span></div>
                </div>
                <div className="composer-options">
                  <div className="option-stack">
                    <span className="option-heading">LENGTH</span>
                    <div className="segmented-options">
                      {[30, 60, 90, 120].map(seconds => {
                        const locked = seconds > (account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds);
                        return <button key={seconds} title={locked ? "Unlock with a paid plan" : scriptDurationSeconds ? "The narration script sets the target runtime" : undefined} className={`duration-option ${duration === seconds ? "selected" : ""} ${locked ? "option-locked" : ""}`} disabled={Boolean(scriptDurationSeconds) && !locked} onClick={() => locked ? changeView("plans") : setDuration(seconds)}>{seconds < 60 ? `${seconds}s` : `${seconds / 60}m`}{locked && <LockKeyhole size={11} />}</button>;
                      })}
                    </div>
                    <span className="option-caption">{scriptDurationSeconds ? `Full script sets about ${scriptDurationSeconds}s at 150 words/min` : `Up to ${account?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds}s on your current access`}</span>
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
                    <button className={`sound-toggle ${narrationEnabled ? "sound-toggle-on" : ""}`} onClick={() => setNarrationEnabled(!narrationEnabled)} aria-pressed={narrationEnabled}><AudioLines size={16} /><span><strong>Narration</strong><small>{narrationEnabled ? "On · exact script" : "Off"}</small></span><i /></button>
                    <button className={`sound-toggle ${musicEnabled ? "sound-toggle-on" : ""}`} onClick={() => setMusicEnabled(!musicEnabled)} aria-pressed={musicEnabled}><Music2 size={16} /><span><strong>Music</strong><small>{musicEnabled ? "On · Lyria soundtrack" : "Off"}</small></span><i /></button>
                  </div>
                  <details className="sound-settings"><summary><Music2 size={14} /> Voice &amp; music direction <ChevronDown size={14} /></summary><div className="sound-settings-grid">
                    <label>NARRATION VOICE<select value={narrationVoice} onChange={event => setNarrationVoice(event.target.value as (typeof NARRATION_VOICES)[number])} disabled={!narrationEnabled}>{NARRATION_VOICES.map(voice => <option key={voice} value={voice}>{voice}</option>)}</select></label>
                    <label>SOUNDTRACK STYLE<select value={musicStyle} onChange={event => setMusicStyle(event.target.value)} disabled={!musicEnabled}>{MUSIC_STYLES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                    <label className="sound-prompt-label">OPTIONAL MUSIC DIRECTION<input value={musicPrompt} onChange={event => setMusicPrompt(event.target.value)} maxLength={280} disabled={!musicEnabled} placeholder="e.g. a gentle lift into an optimistic ending" /></label>
                  </div></details>
                  <button className="button-primary button-create" onClick={handleCreateDraft} disabled={createDraft.isPending}>
                    <span>{createDraft.isPending ? "Preparing…" : "Build my scene draft"}</span><span className="button-icon">{createDraft.isPending ? <span className="mini-spinner" /> : <ArrowDown size={16} />}</span>
                  </button>
                </div>
                <div className="composer-footnote"><ShieldCheck size={13} /> Duration, styles, and scene prompts are checked before saving. Rendering shows an estimated Google API charge and asks for confirmation first.</div>
              </section>

              <section className="recent-section prompt-starters">
                <div className="section-heading"><div><p className="eyebrow">SAMPLE PROMPTS · NOT SAVED PROJECTS</p><h2>Prompt starters</h2></div></div>
                <p className="welcome-sub">Choose a starting point to place its idea in the composer. It becomes a project only when you save a scene draft.</p>
                <div className="project-grid">
                  {projectExamples.map(item => <button className="project-card" key={item.title} onClick={() => { setPrompt(item.title === "Foxfire at dusk" ? "A tiny orange fox finds a glowing doorway beneath an old forest bridge at sunset." : item.title === "A garden on Mars" ? "An astronaut discovers a small blue flower blooming on the red planet." : "A little bird opens an umbrella in a miniature rooftop garden during a summer shower."); setStyle(item.style === "3D Toon" ? "3d-toon" : item.style === "Realistic" ? "realistic" : "claymation"); document.getElementById("story-prompt")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
                    <div className={`project-thumb project-tone-${item.tone}`}><img src={item.image} alt={`Sample ${item.style} animation`} /><span className="project-status">PROMPT STARTER</span></div><div className="project-card-meta"><div><strong>{item.title}</strong><span>{item.style} · Sample prompt</span></div><ChevronRight size={17}/></div>
                  </button>)}
                </div>
              </section>
            </>
          )}

          {view === "ideas" && (isAuthenticated ? (
            <IdeaLab onUseIdea={useIdea} availableStyles={[...allowedStyleIds]} />
          ) : (
            <section className="idea-login-card"><div className="idea-login-icon"><Lightbulb size={22} /></div><p className="eyebrow">BRAINSTORM LAB</p><h1>Make room for the <em>next idea.</em></h1><p>Sign in to generate a private idea set from your brief and turn one direction into a storyboard.</p><button className="button-primary" onClick={beginLogin}>Sign in to brainstorm <ChevronRight size={15} /></button><small>Idea prompts use the configured Gemini API and are not saved until you choose to create a project.</small></section>
          ))}

          {view === "editor" && (
            <section className="editor-page">
              <div className="editor-titlebar" id="storyboard-heading" tabIndex={-1}><button className="back-link" onClick={() => changeView("studio")}><ArrowLeft size={16} /> Back to Studio</button><div className="editor-title"><div><p className="eyebrow">STEP 2 · STORYBOARD <span className="eyebrow-dot" /> {selected?.status ?? "DRAFT"}</p><h1>{selected?.title ?? "Choose a scene draft"}</h1></div><div className="editor-actions"><span className="autosave-label" aria-live="polite">{editorSaving ? <span className="mini-spinner" aria-hidden="true" /> : <CheckCircle2 size={14} />} {editorSaving ? "Saving…" : editorHasUnsavedChanges ? "Unsaved edits" : "All changes saved"}</span><button className="button-primary" onClick={() => changeView("plans")}><Sparkles size={15} /> Plans & credits</button></div></div></div>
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
                      <div className="timeline-header"><div><strong>SCENE TIMELINE</strong><span>{shots.length} scenes <i>·</i> reorder with arrows · timing stays balanced</span></div><span className="timeline-total">{selected?.durationSeconds}s total</span></div>
                      <div className="visual-timeline" role="group" aria-label="Scene timeline proportions">
                        {timelinePreview.map((shot, index) => <button className="visual-timeline-segment" key={shot.id} style={{ flex: `${Math.max(1, shot.durationSeconds)} 1 0%` }} title={`Scene ${index + 1}: ${shot.durationSeconds} seconds`} onClick={() => document.getElementById(`scene-card-${shot.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
                          <span>{String(index + 1).padStart(2, "0")}</span><small>{shot.durationSeconds}s</small>
                        </button>)}
                      </div>
                      <div className="shot-sequence">
                        {shots.map((shot, index) => <div className="shot-timeline-card" key={shot.id}><div className="shot-timeline-thumb"><img src={thumbnails[shot.visualStyle as keyof typeof thumbnails] || thumbnails["3d-toon"]} alt="" /><span>{String(index + 1).padStart(2, "0")}</span></div><div className="shot-timeline-copy"><strong>{["Opening frame", "The moment", "Closing beat"][index] ?? `Scene ${index + 1}`}</strong><small>{shot.durationSeconds}s · {VISUAL_STYLES.find(item => item.id === shot.visualStyle)?.name ?? shot.visualStyle}</small></div><div className="reorder-controls"><button className="icon-button mini-icon" disabled={projectLocked || index === 0 || reorderShots.isPending} onClick={() => moveShot(index, -1)} aria-label="Move shot up"><ArrowUp size={14} /></button><button className="icon-button mini-icon" disabled={projectLocked || index === shots.length - 1 || reorderShots.isPending} onClick={() => moveShot(index, 1)} aria-label="Move shot down"><ArrowDown size={14} /></button></div></div>)}
                      </div>
                    </div>
                    <div className="shot-inspector"><div className="inspector-heading"><div><p className="eyebrow">SHOT CONTROLS</p><h2>Shape the scene</h2></div><span className="controls-tag">PROMPT + STYLE</span></div>
                      {shots.map((shot, index) => {
                        const value = savedShots[shot.id] ?? { prompt: shot.prompt, visualStyle: shot.visualStyle };
                        const previewShot = timelinePreview.find(item => item.id === shot.id) ?? shot;
                        const durationValue = durationEdit?.shotId === shot.id ? durationEdit.seconds : shot.durationSeconds;
                        const durationMax = Math.max(1, (selected?.durationSeconds ?? shots.length) - Math.max(0, shots.length - 1));
                        return <article className="shot-edit-card" id={`scene-card-${shot.id}`} key={shot.id}>
                          <div className="shot-edit-head"><div className="shot-number">{String(index + 1).padStart(2, "0")}</div><div><strong>{["Opening frame", "The moment", "Closing beat"][index] ?? `Scene ${index + 1}`}</strong><span>{previewShot.durationSeconds} seconds</span></div><button className="icon-button mini-icon" title={index === 0 ? "Move down" : "Move up"} onClick={() => moveShot(index, index === 0 ? 1 : -1)}>{index === 0 ? <ArrowDown size={14} /> : <ArrowUp size={14} />}</button></div>
                          <div className="scene-duration-control"><label htmlFor={`scene-duration-${shot.id}`}><span>SCENE LENGTH</span><strong>{durationValue}s</strong></label><input id={`scene-duration-${shot.id}`} type="range" min={1} max={durationMax} step={1} value={durationValue} disabled={projectLocked || setShotDuration.isPending} onChange={event => setDurationEdit({ shotId: shot.id, seconds: Number(event.target.value) })} aria-label={`Duration of scene ${index + 1}`} /><div className="scene-duration-footer"><span>{projectLocked ? "Timing is locked while this render is active." : `Other scenes rebalance to keep the full ${selected?.durationSeconds}s runtime.`}</span>{durationEdit?.shotId === shot.id && durationEdit.seconds !== shot.durationSeconds && <button className="button-small" type="button" onClick={() => saveShotTiming(shot.id)} disabled={projectLocked || setShotDuration.isPending}>{setShotDuration.isPending ? "Saving…" : "Save timing"}</button>}</div></div>
                          <label className="inspector-label" htmlFor={`shot-prompt-${shot.id}`}>SCENE PROMPT</label>
                          <textarea id={`shot-prompt-${shot.id}`} className="shot-prompt-input" value={value.prompt} disabled={projectLocked} onChange={event => setSavedShots(previous => ({ ...previous, [shot.id]: { ...value, prompt: event.target.value } }))} maxLength={1200} />
                          <label className="inspector-label" htmlFor={`shot-style-${shot.id}`}>VISUAL STYLE</label>
                          <div className="select-wrap"><select id={`shot-style-${shot.id}`} className="shot-style-select" value={value.visualStyle} disabled={projectLocked} onChange={event => setSavedShots(previous => ({ ...previous, [shot.id]: { ...value, visualStyle: event.target.value } }))}>{VISUAL_STYLES.map(item => <option key={item.id} value={item.id} disabled={!allowedStyleIds.has(item.id)}>{item.name}{allowedStyleIds.has(item.id) ? "" : " · upgrade"}</option>)}</select><ChevronDown size={15} /></div>
                          <div className="shot-edit-footer"><span>{value.prompt.length}/1200</span><button className="button-small" onClick={() => saveShot(shot.id, shot.prompt, shot.visualStyle)} disabled={projectLocked || updateShot.isPending || (value.prompt === shot.prompt && value.visualStyle === shot.visualStyle)}>{updateShot.isPending ? "Saving…" : "Save scene"}</button></div>
                        </article>;
                      })}
                      <div className="inspector-note"><LockKeyhole size={14} /><span>Trial access: 60 seconds max, 3 styles, 10 credits.</span><button onClick={() => changeView("plans")}>Upgrade</button></div>
                    </div>
                  </div>
                  {selected && currentEditSettings && <section className="editor-settings-panel" aria-label="Final edit settings">
                    <div className="editor-settings-heading"><div><p className="eyebrow">FINAL EDIT</p><h2>Make it feed-ready</h2><span>Small finishing choices, saved with this project.</span></div><span className="editor-settings-badge">SIMPLE MIX</span></div>
                    <div className="editor-settings-grid">
                      <label className="editor-setting-select">BETWEEN SCENES<select value={currentEditSettings.transitionStyle} disabled={projectLocked} onChange={event => setEditorSettingsDraft(previous => ({ ...(previous ?? currentEditSettings), transitionStyle: event.target.value as "cut" | "crossfade" }))}><option value="cut">Clean cut</option><option value="crossfade">Soft crossfade</option></select><small>Applied only where one scene ends and the next begins.</small></label>
                      <label className="editor-caption-setting"><input type="checkbox" checked={currentEditSettings.captionsEnabled} disabled={projectLocked || !selected.narrationEnabled || !selected.narrationScript?.trim()} onChange={event => setEditorSettingsDraft(previous => ({ ...(previous ?? currentEditSettings), captionsEnabled: event.target.checked }))} /><span><strong><Captions size={15} /> On-video captions</strong><small>{selected.narrationScript?.trim() ? "Timed from the complete saved narration script." : "Add an enabled narration script to use captions."}</small></span></label>
                      <label className="editor-volume-setting"><span><strong>Narration</strong><b>{currentEditSettings.narrationVolume}%</b></span><input type="range" min={0} max={150} step={1} value={currentEditSettings.narrationVolume} disabled={projectLocked} onChange={event => setEditorSettingsDraft(previous => ({ ...(previous ?? currentEditSettings), narrationVolume: Number(event.target.value) }))} /><small>0% skips TTS; 100% is normal voice level.</small></label>
                      <label className="editor-volume-setting"><span><strong>Music</strong><b>{currentEditSettings.musicVolume}%</b></span><input type="range" min={0} max={100} step={1} value={currentEditSettings.musicVolume} disabled={projectLocked} onChange={event => setEditorSettingsDraft(previous => ({ ...(previous ?? currentEditSettings), musicVolume: Number(event.target.value) }))} /><small>0% skips Lyria; 20% is the default.</small></label>
                    </div>
                    <div className="editor-settings-footer"><span>{projectLocked ? "Edit settings lock while this render is active." : "Caption timing is estimated evenly from the full script; no words are removed."}</span><button className="button-small" type="button" onClick={saveEditSettings} disabled={projectLocked || !editSettingsDirty || updateEditSettings.isPending}>{updateEditSettings.isPending ? "Saving…" : "Save final edit"}</button></div>
                  </section>}
                  <div className="editor-sound-row"><div className="sound-row-icon"><Music2 size={17} /></div><div><strong>Saved sound direction</strong><span>{selected?.narrationEnabled ? `Narration · ${selected.narrationVoice} voice` : "Narration off"} · {selected?.musicEnabled ? `${MUSIC_STYLES.find(item => item.id === selected.musicStyle)?.name ?? "Music"} soundtrack` : "Music off"}</span></div><button className="sound-edit-link" onClick={() => changeView("studio")}>New story options <ChevronRight size={14} /></button></div>
                  {selected?.narrationScript && <details className="saved-script-view"><summary>View saved narration · {selected.narrationScript.trim().split(/\s+/).filter(Boolean).length} words</summary><p>{selected.narrationScript}</p></details>}
                  {selectedProjectId && selected && (editorHasUnsavedChanges || editorSaving) ? <div className="render-message" role="status">Save all scene, timing, and final-edit changes before reviewing the render estimate.</div> : selectedProjectId && selected && <RenderPanel key={selectedProjectId} projectId={selectedProjectId} projectTitle={selected.title} durationSeconds={selected.durationSeconds} narrationEnabled={Boolean(selected.narrationEnabled)} narrationVolume={selected.narrationVolume} musicEnabled={Boolean(selected.musicEnabled)} musicVolume={selected.musicVolume} onReturnStoryboard={() => { const heading = document.getElementById("storyboard-heading"); if (heading) { window.scrollTo({ top: heading.getBoundingClientRect().top + window.scrollY - 90, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); heading.focus({ preventScroll: true }); } }} />}
                </>
              )}
            </section>
          )}

          {view === "plans" && (
            <section className="plans-page">
              <div className="plans-intro"><p className="eyebrow">A LITTLE ROOM TO MAKE MORE</p><h1>Find your <em>creative pace.</em></h1><p>Every new account gets one 7-day trial: 10 credits, three styles, and videos up to 60 seconds. Creator supports up to 60 seconds, Pro up to 90, and Studio up to two minutes. A provided narration script sets the target runtime at about 150 words per minute; Reelcraft never cuts off a script to fit a tier. If you select a plan during the trial, billing begins after day seven; after the trial expires, a new subscription starts immediately.</p></div>
              <div className="current-plan-banner"><div className="current-plan-icon"><Sparkles size={17} /></div><div><strong>{account?.isPaid ? `${String(account.plan).toUpperCase()} PLAN` : account?.trialActive ? "YOUR 7-DAY FREE TRIAL" : "YOUR TRIAL HAS ENDED"}</strong><span>{account?.isPaid ? `${account.credits} credits available · Up to ${account.maxDurationSeconds} seconds · all styles` : `${currentCredits} credits · ${FREE_TRIAL.styleCount} styles · up to ${FREE_TRIAL.maxDurationSeconds} seconds`}</span></div><button className="button-outline" onClick={() => { if (account?.isPaid) portal.mutate({ origin: window.location.origin }); else changeView("studio"); }}>{account?.isPaid ? "Manage plan" : "Back to Studio"}<ChevronRight size={14} /></button></div>
              <div className="plan-grid">
                {(Object.values(PLANS) as (typeof PLANS)[PlanKey][]).map(plan => <article className={`plan-card ${plan.key === "pro" ? "plan-featured" : ""}`} key={plan.key}>
                  {plan.key === "pro" && <div className="plan-ribbon">MOST LOVED</div>}
                  <div className="plan-card-top"><div><span className={`plan-icon plan-icon-${plan.key}`}><Sparkles size={17} /></span><h2>{plan.name}</h2></div>{plan.key === "pro" && <span className="plan-star">✳</span>}</div>
                  <p className="plan-description">{plan.description}</p>
                  <div className="plan-price"><strong>{formatMoney(plan.priceCents)}</strong><span>/ month</span></div>
                  <div className="plan-credit-line"><span className="coin-icon">✦</span><strong>{plan.credits.toLocaleString()}</strong><span>generation credits / month</span></div>
                  <ul className="plan-includes"><li><Check size={15} /> Up to {plan.maxDurationSeconds >= 120 ? "2-minute" : `${plan.maxDurationSeconds}-second`} shorts</li><li><Check size={15} /> All {VISUAL_STYLES.length} visual styles</li><li><Check size={15} /> Credits granted after successful payment</li><li><Check size={15} /> One 7-day free trial per account</li></ul>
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

          <footer className="page-footer"><span>© 2026 Reelcraft Studio</span><span>Made for stories still taking shape <span className="footer-spark">✳</span></span><button onClick={() => toast.message("Support contact details will be published here before launch.")}>Support</button></footer>
        </div>
      </main>
    </div>
  );
}
