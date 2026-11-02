import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clapperboard, Download, LoaderCircle, Play, Share2, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { SocialPublishPanel } from "./SocialPublishPanel";

interface RenderPanelProps {
  projectId: number;
  projectTitle: string;
  durationSeconds: number;
  narrationEnabled: boolean;
  narrationVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
}

const activeStatuses = new Set(["queued", "running", "assembling"]);

function money(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatDuration(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

export function RenderPanel({ projectId, projectTitle, durationSeconds, narrationEnabled, narrationVolume, musicEnabled, musicVolume }: RenderPanelProps) {
  const utils = trpc.useUtils();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [caption, setCaption] = useState(projectTitle);

  const quote = trpc.rendering.quote.useQuery({ projectId }, { retry: false, refetchOnWindowFocus: true });
  const status = trpc.rendering.status.useQuery({ projectId }, {
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: query => {
      const result = query.state.data;
      return result && activeStatuses.has(result.status) ? 5000 : false;
    },
  });
  const advance = trpc.rendering.advance.useMutation();
  const start = trpc.rendering.start.useMutation({
    onSuccess: async () => {
      setConfirmOpen(false);
      setApproved(false);
      toast.success("Render started. Keep this project open or return to resume its progress.");
      await Promise.all([
        utils.rendering.status.invalidate({ projectId }),
        utils.rendering.quote.invalidate({ projectId }),
        utils.billing.summary.invalidate(),
        utils.studio.getProject.invalidate({ projectId }),
        utils.studio.listProjects.invalidate(),
      ]);
    },
    onError: error => {
      setConfirmOpen(false);
      setApproved(false);
      void utils.rendering.quote.invalidate({ projectId });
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
    setApproved(false);
  }, [quote.data?.quoteVersion]);

  const startConfirmation = () => {
    setApproved(false);
    setConfirmOpen(true);
  };

  const confirmRender = () => {
    if (!approved || !quote.data?.allowed || !quote.data.quoteVersion) return;
    start.mutate({ projectId, quoteVersion: quote.data.quoteVersion, userConfirmed: true });
  };

  const latestOutput = job?.status === "completed" ? job.outputUrl : null;
  const narrationLabel = !narrationEnabled ? "Off" : narrationVolume === 0 ? "Muted" : job?.narrationStatus === "completed" ? "Ready" : "Included";
  const musicLabel = !musicEnabled ? "Off" : musicVolume === 0 ? "Muted" : job?.musicStatus === "completed" ? "Ready" : "Included";

  return (
    <section className="render-console" aria-label="Render video">
      <div className="render-console-heading">
        <div className="render-console-icon"><Clapperboard size={18} /></div>
        <div><p className="eyebrow">FINAL CUT</p><h2>Render your short</h2><p>Generated clips, optional narration, captions, transitions, and a balanced soundtrack are assembled into one MP4.</p></div>
        {job?.status === "completed" && <span className="render-state render-state-complete"><CheckCircle2 size={13} /> READY</span>}
      </div>

      {quote.isLoading ? <div className="render-placeholder"><LoaderCircle className="spin-icon" size={18} /> Checking this project's plan and credit access…</div> : quote.error ? <div className="render-message render-message-error"><AlertCircle size={17} /> {quote.error.message}</div> : quote.data && !quote.data.allowed ? (
        <div className="render-blocked">
          <p className="render-blocked-title"><AlertCircle size={16} /> This render needs a change first</p>
          <ul>{quote.data.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
          <p className="render-blocked-hint">Your full narration script will not be shortened. Adjust the script, choose an allowed style, or view plans and credits.</p>
        </div>
      ) : quote.data && (
        <>
          <div className="render-summary-grid">
            <div><span>OUTPUT</span><strong>Vertical · 720p</strong><small>Up to {formatDuration(quote.data.maxDurationSeconds)} on your current access</small></div>
            <div><span>APP CREDIT RESERVE</span><strong>{quote.data.creditCost} credits</strong><small>Actual clip usage is reconciled after the render</small></div>
            <div><span>GOOGLE API ESTIMATE</span><strong>Up to {money(quote.data.estimatedProviderCostUsd)}</strong><small>Billed by Google to the configured Gemini API account</small></div>
            <div><span>SOUND</span><strong>Voice {narrationLabel} · Music {musicLabel}</strong><small>0% skips that audio provider generation; caption/transition work runs in the local renderer</small></div>
          </div>
          {job && job.status === "completed" && latestOutput ? (
            <div className="render-result">
              <video className="render-video" controls playsInline preload="metadata" src={latestOutput} aria-label="Completed Reelcraft short" />
              <div className="render-result-meta"><span><CheckCircle2 size={15} /> {formatDuration(job.finalDurationSeconds)} · charged {job.billedCredits} credits</span><div className="render-result-actions"><a className="button-outline" href={`${latestOutput}?download=1`}><Download size={14} /> Download</a><button className="button-primary" onClick={() => { setCaption(projectTitle); setShareOpen(true); }}><Share2 size={14} /> Share</button></div></div>
            </div>
          ) : active && job ? (
            <div className="render-progress" aria-live="polite">
              <div className="render-progress-head"><span><LoaderCircle className="spin-icon" size={16} /> {job.status === "assembling" ? "Mixing audio and assembling your MP4" : "Creating your video and sound"}</span><strong>{progress}%</strong></div>
              <div className="render-progress-track"><span style={{ width: `${progress}%` }} /></div>
              <div className="render-progress-details"><span>{job.completedSegments}/{job.totalSegments} video clips</span><span>Narration {narrationLabel} · Music {musicLabel}</span><span>Last update {new Date(job.updatedAt).toLocaleTimeString()}</span></div>
            </div>
          ) : job && job.status === "failed" ? (
            <div className="render-message render-message-error"><AlertCircle size={17} /><span><strong>Render stopped.</strong> {job.errorMessage || "Your saved project is intact. The reserved app credits were returned."}</span></div>
          ) : (
            <div className="render-ready-row"><div><strong>{formatDuration(durationSeconds)} target · {quote.data.creditCost} credits reserved</strong><span>Up to one retry per clip is included on paid plans; unused app credits are returned.</span></div><button className="button-primary" onClick={startConfirmation}><Play size={14} /> Review render cost</button></div>
          )}
          {active && job && <button className="render-resume-link" type="button" onClick={() => advance.mutate({ jobId: job.id })} disabled={advance.isPending}>Check progress now <span>·</span> {advance.isPending ? "Checking…" : "Resume if needed"}</button>}
          <p className="render-disclaimer"><ShieldCheck size={13} /> Google API pricing is approximate and can change. Reelcraft reserves the quoted app credits; a completed render is settled against provider output. No provider generation runs until you confirm below.</p>
        </>
      )}

      {confirmOpen && quote.data && <div className="render-confirm-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setConfirmOpen(false); }}>
        <section className="render-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="render-confirm-title">
          <div className="render-confirm-symbol"><Sparkles size={18} /></div>
          <p className="eyebrow">ONE LAST LOOK</p>
          <h3 id="render-confirm-title">Start this render?</h3>
          <p>Google receives your scene prompts and saved story text. Only non-muted narration and music are generated; 0% skips that provider call. Captions, transitions, and the final mix are assembled locally, then your MP4 is stored in this project.</p>
          <div className="render-confirm-estimate"><span>App credits reserved</span><strong>{quote.data.creditCost}</strong><span>Estimated Google API charge</span><strong>up to {money(quote.data.estimatedProviderCostUsd)}</strong></div>
          <p className="render-confirm-note">Your scene prompts, narration script, and soundtrack brief are sent to Google Gemini. Background interactions are retained by Google for up to 55 days on paid-tier usage. Google bills the owner of the configured key separately; completed provider work may still be billed if a later part of the render fails. Unused Reelcraft credits are returned.</p>
          <label className="render-approval"><input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} /><span>I reviewed the estimate and Google data/billing note, and authorize this render.</span></label>
          <div className="render-confirm-actions"><button type="button" className="button-outline" onClick={() => setConfirmOpen(false)}>Not now</button><button type="button" className="button-primary" disabled={!approved || start.isPending} onClick={confirmRender}>{start.isPending ? "Starting…" : "Confirm & render"}</button></div>
        </section>
      </div>}

      {shareOpen && latestOutput && <SocialPublishPanel videoUrl={latestOutput} durationSeconds={job?.finalDurationSeconds ?? durationSeconds} caption={caption} onCaptionChange={setCaption} onClose={() => setShareOpen(false)} />}
    </section>
  );
}
