import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Clapperboard, Download, LoaderCircle, Play, RotateCcw, Share2, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { SocialPublishPanel } from "./SocialPublishPanel";
import { WorkflowJourney } from "./WorkflowJourney";

interface RenderPanelProps {
  projectId: number;
  projectTitle: string;
  durationSeconds: number;
  narrationEnabled: boolean;
  narrationVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  onReturnStoryboard: () => void;
}

const activeStatuses = new Set(["queued", "running", "assembling"]);

function money(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatDuration(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

export function RenderPanel({ projectId, projectTitle, durationSeconds, narrationEnabled, narrationVolume, musicEnabled, musicVolume, onReturnStoryboard }: RenderPanelProps) {
  const utils = trpc.useUtils();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [caption, setCaption] = useState(projectTitle);
  const reviewButton = useRef<HTMLButtonElement | null>(null);

  // This protected quote includes the authenticated wallet balance and binds it to quoteVersion.
  const quote = trpc.rendering.quote.useQuery({ projectId }, { retry: false, refetchOnWindowFocus: true });
  const status = trpc.rendering.status.useQuery({ projectId }, {
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: query => {
      const result = query.state.data;
      return result && activeStatuses.has(result.status) ? 5000 : false;
    },
  });
  const projectForShare = trpc.studio.getProject.useQuery({ projectId }, { enabled: shareOpen, retry: false });
  const advance = trpc.rendering.advance.useMutation();
  const start = trpc.rendering.start.useMutation({
    onSuccess: async () => {
      setConfirmOpen(false);
      setApproved(false);
      toast.success("Render started. You can leave this page and return to check progress.");
      await Promise.all([
        utils.rendering.status.invalidate({ projectId }),
        utils.rendering.quote.invalidate({ projectId }),
        utils.billing.summary.invalidate(),
        utils.studio.getProject.invalidate({ projectId }),
        utils.studio.listProjects.invalidate(),
        utils.studio.dashboardStats.invalidate(),
      ]);
    },
    onError: error => {
      setConfirmOpen(false);
      setApproved(false);
      // A lost response can follow a committed reservation. Reconcile, never retry start automatically.
      void Promise.all([
        utils.rendering.status.invalidate({ projectId }),
        utils.rendering.quote.invalidate({ projectId }),
        utils.billing.summary.invalidate(),
        utils.studio.getProject.invalidate({ projectId }),
        utils.studio.listProjects.invalidate(),
        utils.studio.dashboardStats.invalidate(),
      ]);
      toast.error(error.message);
    },
  });

  const job = status.data;
  const active = Boolean(job && activeStatuses.has(job.status));
  const progress = useMemo(() => {
    if (!job?.totalSegments) return 0;
    return Math.min(100, Math.round(job.completedSegments / job.totalSegments * 100));
  }, [job?.completedSegments, job?.totalSegments]);

  useEffect(() => {
    if (!job?.id || !active) return;
    const resume = () => advance.mutate({ jobId: job.id }, { onError: () => undefined });
    resume();
    const timer = window.setInterval(resume, 15_000);
    return () => window.clearInterval(timer);
  }, [job?.id, active]);

  useEffect(() => {
    if (job?.status !== "completed" && job?.status !== "failed") return;
    void Promise.all([
      utils.billing.summary.invalidate(),
      utils.rendering.quote.invalidate({ projectId }),
      utils.studio.getProject.invalidate({ projectId }),
      utils.studio.listProjects.invalidate(),
      utils.studio.dashboardStats.invalidate(),
    ]);
  }, [job?.id, job?.status, projectId, utils]);

  useEffect(() => {
    setApproved(false);
  }, [quote.data?.quoteVersion, quote.isFetching]);

  const startConfirmation = (event: MouseEvent<HTMLButtonElement>) => {
    reviewButton.current = event.currentTarget;
    setApproved(false);
    setConfirmOpen(true);
    // Refresh both price and wallet together; opening review never starts provider work.
    void quote.refetch();
  };

  const canConfirm = Boolean(approved && quote.data?.allowed && !quote.isFetching && !quote.error
    && !status.isFetching && !status.error && !active && !start.isPending
    && quote.data.availableCredits >= quote.data.creditCost);
  const confirmRender = () => {
    if (!canConfirm || !quote.data?.quoteVersion) return;
    start.mutate({ projectId, quoteVersion: quote.data.quoteVersion, userConfirmed: true });
  };

  const latestOutput = job?.status === "completed" ? job.outputUrl : null;
  const narrationLabel = !narrationEnabled ? "Off" : narrationVolume === 0 ? "Muted" : job?.narrationStatus === "completed" ? "Ready" : "Included";
  const musicLabel = !musicEnabled ? "Off" : musicVolume === 0 ? "Muted" : job?.musicStatus === "completed" ? "Ready" : "Included";
  const stepLabel = latestOutput ? "STEP 5 · EXPORT" : active ? "STEP 4 · RENDER" : "STEP 3 · COST REVIEW";

  return (
    <section className="render-console" aria-label="Render video">
      <div className="render-console-heading">
        <div className="render-console-icon"><Clapperboard size={18} /></div>
        <div><p className="eyebrow">{stepLabel}</p><h2>{latestOutput ? "Your short is ready" : "Render your short"}</h2><p>Generated clips, optional narration, captions, transitions, and a balanced soundtrack are assembled into one MP4.</p></div>
        {job?.status === "completed" && <span className="render-state render-state-complete"><CheckCircle2 size={13} /> READY</span>}
      </div>

      {status.isLoading ? <div className="render-placeholder" role="status"><LoaderCircle className="spin-icon" size={18} /> Checking render status…</div> : status.error ? <div className="render-message render-message-error" role="alert"><AlertCircle size={17} /><span>Render status is unavailable. {status.error.message}</span><button className="button-outline" type="button" onClick={() => void status.refetch()}>Check again</button></div> : null}

      {/* Existing output and recovery must not disappear when reserved credits lower eligibility. */}
      {job?.status === "completed" && latestOutput ? (
        <div className="render-result">
          <video className="render-video" controls playsInline preload="metadata" src={latestOutput} aria-label="Completed Reelcraft short" />
          <div className="render-result-meta"><span><CheckCircle2 size={15} /> {formatDuration(job.finalDurationSeconds)} · charged {job.billedCredits} credits</span><div className="render-result-actions"><a className="button-outline" href={`${latestOutput}?download=1`}><Download size={14} /> Download MP4</a><button className="button-primary" onClick={() => { setCaption(projectTitle); setShareOpen(true); }}><Share2 size={14} /> Export kit</button></div></div>
        </div>
      ) : active && job ? (
        <div className="render-progress" aria-live="polite">
          <div className="render-progress-head"><span><LoaderCircle className="spin-icon" size={16} /> {job.status === "assembling" ? "Mixing audio and assembling your MP4" : job.status === "queued" ? "Render queued" : "Creating your video and sound"}</span><strong>{progress}% clips</strong></div>
          <div className="render-progress-track"><span style={{ width: `${progress}%` }} /></div>
          <div className="render-progress-details"><span>{job.completedSegments}/{job.totalSegments} video clips</span><span>Narration {narrationLabel} · Music {musicLabel}</span><span>Last update {new Date(job.updatedAt).toLocaleTimeString()}</span></div>
        </div>
      ) : job?.status === "failed" ? (
        <div className="render-recovery" role="status">
          <div className="render-message render-message-error"><AlertCircle size={17} /><div><strong>Render stopped. Your storyboard is safe.</strong><p>{job.errorMessage || "The render could not be completed."}</p><p>Reserved Reelcraft credits were returned. Google may still charge for completed provider work.</p></div></div>
          <div className="render-recovery-actions"><button className="button-outline" type="button" onClick={onReturnStoryboard}><ArrowLeft size={14} /> Return to storyboard</button><button className="button-primary" type="button" onClick={startConfirmation} disabled={!quote.data?.allowed || quote.isFetching || Boolean(quote.error) || status.isFetching || start.isPending}><RotateCcw size={14} /> Review retry cost</button></div>
        </div>
      ) : null}
      {active && job && <button className="render-resume-link" type="button" onClick={() => advance.mutate({ jobId: job.id })} disabled={advance.isPending}>Check progress now <span>·</span> {advance.isPending ? "Checking…" : "Resume if needed"}</button>}

      {!active && !latestOutput && (quote.isLoading ? <div className="render-placeholder"><LoaderCircle className="spin-icon" size={18} /> Checking this project's plan and credit access…</div> : quote.error ? <div className="render-message render-message-error" role="alert"><AlertCircle size={17} /><span>{quote.error.message}</span><button className="button-outline" type="button" onClick={() => void quote.refetch()}>Refresh estimate</button></div> : quote.data && !quote.data.allowed ? (
        <div className="render-blocked">
          <p className="render-blocked-title"><AlertCircle size={16} /> This render needs a change first</p>
          <ul>{quote.data.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
          <p className="render-blocked-hint">Your full narration script will not be shortened. Adjust the script, choose an allowed style, or view plans and credits.</p>
        </div>
      ) : quote.data && (
        <>
          <div className="render-summary-grid">
            <div><span>OUTPUT</span><strong>Vertical · 720p</strong><small>Up to {formatDuration(quote.data.maxDurationSeconds)} on your current access</small></div>
            <div><span>APP CREDIT RESERVE</span><strong>{quote.data.creditCost} credits</strong><small>{quote.data.availableCredits} available · actual clip usage is reconciled after the render</small></div>
            <div><span>GOOGLE API ESTIMATE</span><strong>Up to {money(quote.data.estimatedProviderCostUsd)}</strong><small>Billed by Google to the configured Gemini API account</small></div>
            <div><span>SOUND</span><strong>Voice {narrationLabel} · Music {musicLabel}</strong><small>0% skips that audio provider generation; caption/transition work runs in the local renderer</small></div>
          </div>
          {!job && !status.error && <div className="render-ready-row"><div><strong>{formatDuration(durationSeconds)} target · {quote.data.creditCost} credits reserved</strong><span>Up to one retry per clip is included on paid plans; unused app credits are returned.</span></div><button className="button-primary" type="button" onClick={startConfirmation} disabled={status.isLoading || status.isFetching || quote.isFetching}><Play size={14} /> Review render cost</button></div>}
        </>
      ))}
      <p className="render-disclaimer"><ShieldCheck size={13} /> Google API pricing is approximate and can change. Reelcraft reserves the quoted app credits; a completed render is settled against provider output. No provider generation runs until you confirm below.</p>

      <Dialog open={confirmOpen} onOpenChange={open => { if (!start.isPending) { setConfirmOpen(open); setApproved(false); } }}>
        <DialogContent className="render-confirm-dialog" showCloseButton={false} onCloseAutoFocus={event => { event.preventDefault(); reviewButton.current?.focus(); }}>
          <WorkflowJourney current="Cost Review" />
          <div className="render-confirm-symbol"><Sparkles size={18} /></div>
          <p className="eyebrow">STEP 3 · COST REVIEW</p>
          <DialogTitle asChild><h3>Start this render?</h3></DialogTitle>
          <DialogDescription>Google receives your scene prompts and saved story text. Only non-muted narration and music are generated; 0% skips that provider call. Captions, transitions, and the final mix are assembled locally, then your MP4 is stored in this project.</DialogDescription>
          {quote.isFetching ? <p className="render-placeholder" role="status"><LoaderCircle className="spin-icon" size={16} /> Refreshing your balance and estimate…</p> : quote.error || !quote.data ? <p className="render-message render-message-error" role="alert">The balance and estimate could not be refreshed. Close this review and try again.</p> : <>
            <div className="render-confirm-estimate"><span>Available account credits</span><strong>{quote.data.availableCredits}</strong><span>App credits reserved</span><strong>{quote.data.creditCost}</strong><span>Balance after reservation</span><strong>{quote.data.availableCredits < quote.data.creditCost ? "Insufficient credits" : quote.data.availableCredits - quote.data.creditCost}</strong><span>Estimated Google API charge</span><strong>up to {money(quote.data.estimatedProviderCostUsd)}</strong></div>
            {!quote.data.allowed && <div className="render-message render-message-error" role="alert">{quote.data.reasons.join(" ")}</div>}
          </>}
          <p className="render-confirm-note">Your scene prompts, narration script, and soundtrack brief are sent to Google Gemini. Background interactions are retained by Google for up to 55 days on paid-tier usage. Google bills the owner of the configured key separately; completed provider work may still be billed if a later part of the render fails. Unused Reelcraft credits are returned.</p>
          <label className="render-approval"><input type="checkbox" checked={approved} disabled={quote.isFetching || Boolean(quote.error) || !quote.data?.allowed || start.isPending} onChange={event => setApproved(event.target.checked)} /><span>I reviewed the estimate and Google data/billing note, and authorize this render.</span></label>
          <div className="render-confirm-actions"><button type="button" className="button-outline" disabled={start.isPending} onClick={() => setConfirmOpen(false)}>Back to storyboard</button><button type="button" className="button-primary" disabled={!canConfirm} onClick={confirmRender}>{start.isPending ? "Starting…" : "Confirm & render"}</button></div>
        </DialogContent>
      </Dialog>

      {shareOpen && latestOutput && <SocialPublishPanel videoUrl={latestOutput} projectTitle={projectTitle} narrationScript={projectForShare.data?.narrationScript ?? ""} captionsEnabled={Boolean(projectForShare.data?.captionsEnabled)} durationSeconds={job?.finalDurationSeconds ?? durationSeconds} caption={caption} onCaptionChange={setCaption} onClose={() => setShareOpen(false)} />}
    </section>
  );
}
