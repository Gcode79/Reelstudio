import { useEffect, useId, useMemo, useState } from "react";
import { ArrowUpRight, Download, FileText, Share2 } from "lucide-react";
import { buildCaptionCues, formatSrtTimestamp } from "../../../shared/editing";
import { SOCIAL_PROVIDER_CAPABILITIES } from "../../../shared/social";
import "./SocialPublishPanel.css";

export interface SocialPublishPanelProps {
  videoUrl: string;
  projectTitle: string;
  narrationScript: string;
  captionsEnabled: boolean;
  durationSeconds: number;
  caption: string;
  onCaptionChange: (caption: string) => void;
  onClose: () => void;
}

type ShortExportTarget = "TikTok" | "Instagram Reels" | "YouTube Shorts";
const shortExportTargets: { label: ShortExportTarget; providerId: string }[] = [
  { label: "TikTok", providerId: "tiktok" },
  { label: "Instagram Reels", providerId: "instagram" },
  { label: "YouTube Shorts", providerId: "youtube" },
];

const uploadDestinations: Record<string, string> = {
  tiktok: "https://www.tiktok.com/upload",
  instagram: "https://www.instagram.com/",
  youtube: "https://studio.youtube.com/",
};

const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "Unknown duration";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

function durationCap(providerId: string) {
  if (providerId === "facebook") return 90;
  if (providerId === "snapchat") return 60;
  if (providerId === "instagram") return 120;
  if (providerId === "youtube") return 180;
  if (providerId === "threads") return 300;
  if (providerId === "linkedin") return 30 * 60;
  if (providerId === "tiktok") return 10 * 60;
  return 20 * 60;
}

function fileStem(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "reelcraft-short";
}

function downloadTextFile(filename: string, text: string, contentType: string) {
  const objectUrl = URL.createObjectURL(new Blob([text], { type: contentType }));
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function SocialPublishPanel({
  videoUrl,
  projectTitle,
  narrationScript,
  captionsEnabled,
  durationSeconds,
  caption,
  onCaptionChange,
  onClose,
}: SocialPublishPanelProps) {
  const titleId = useId();
  const videoIsValid = Boolean(videoUrl.trim());
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [preparingShare, setPreparingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [exportTarget, setExportTarget] = useState<ShortExportTarget>("TikTok");
  const [uploadTitle, setUploadTitle] = useState(projectTitle.slice(0, 100));
  const targetProviderId = shortExportTargets.find(target => target.label === exportTarget)?.providerId ?? "tiktok";
  const targetLimitSeconds = durationCap(targetProviderId);
  const targetFits = targetProviderId === "tiktok" ? null : durationSeconds <= targetLimitSeconds;
  const safeDurationSeconds = Number.isFinite(durationSeconds) ? Math.max(1, Math.floor(durationSeconds)) : 0;
  const basename = fileStem(projectTitle);
  const subtitleText = useMemo(() => {
    if (!narrationScript.trim() || safeDurationSeconds < 1) return "";
    return buildCaptionCues(narrationScript, safeDurationSeconds)
      .map((cue, index) => `${index + 1}\n${formatSrtTimestamp(cue.startSeconds)} --> ${formatSrtTimestamp(cue.endSeconds)}\n${cue.text}`)
      .join("\n\n");
  }, [narrationScript, safeDurationSeconds]);

  useEffect(() => {
    setUploadTitle(projectTitle.slice(0, 100));
  }, [projectTitle]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!videoIsValid) return;
    setPreparingShare(true);
    setShareError(null);
    void fetch(videoUrl, { credentials: "same-origin" })
      .then(async response => {
        if (!response.ok) throw new Error("The saved video could not be prepared. You can still download it.");
        const blob = await response.blob();
        if (!blob.size || blob.size > 128 * 1024 * 1024) throw new Error("This video is too large for the device share sheet. Download it instead.");
        return new File([blob], `${basename}.mp4`, { type: "video/mp4" });
      })
      .then(file => { if (!cancelled) setShareFile(file); })
      .catch(error => { if (!cancelled) setShareError(error instanceof Error ? error.message : "The video could not be prepared for sharing."); })
      .finally(() => { if (!cancelled) setPreparingShare(false); });
    return () => { cancelled = true; };
  }, [basename, videoIsValid, videoUrl]);

  const metadata = useMemo(() => ({
    formatVersion: 1,
    destination: exportTarget,
    title: exportTarget === "YouTube Shorts" ? (uploadTitle.trim() || projectTitle).slice(0, 100) : projectTitle,
    caption: caption.trim(),
    video: {
      filename: `${basename}.mp4`,
      durationSeconds: safeDurationSeconds,
      aspectRatio: "9:16",
      resolution: "720p",
      codec: "H.264",
    },
    subtitles: subtitleText ? {
      filename: `${basename}.srt`,
      timing: "Proportional to narration script length; not word-aligned.",
      burnedIntoVideo: captionsEnabled,
    } : null,
    publishing: {
      mode: "manual-upload",
      accountConnected: false,
      publishedByReelcraft: false,
      reminder: "Review destination, audience/privacy, caption, and media in the platform before publishing.",
    },
  }), [basename, captionsEnabled, caption, exportTarget, projectTitle, safeDurationSeconds, subtitleText, uploadTitle]);

  function shareToDevice() {
    if (shareFile && navigator.share && navigator.canShare?.({ files: [shareFile] })) {
      void navigator.share({ files: [shareFile], title: `Reelcraft · ${exportTarget}`, text: caption || undefined }).catch(error => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setShareError("The device share sheet did not open. Download the MP4 to continue.");
      });
      return;
    }
    window.location.assign(`${videoUrl}?download=1`);
  }

  function downloadCaption() {
    if (!caption.trim()) return;
    downloadTextFile(`${basename}-${targetProviderId}-caption.txt`, `${caption.trim()}\n`, "text/plain;charset=utf-8");
  }

  function downloadSubtitles() {
    if (!subtitleText) return;
    downloadTextFile(`${basename}.srt`, `${subtitleText}\n`, "application/x-subrip;charset=utf-8");
  }

  function downloadMetadata() {
    downloadTextFile(`${basename}-${targetProviderId}-upload.json`, `${JSON.stringify(metadata, null, 2)}\n`, "application/json;charset=utf-8");
  }

  return (
    <div
      className="social-publish-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section aria-labelledby={titleId} aria-modal="true" className="social-publish-panel" role="dialog">
        <header className="social-publish-header">
          <div>
            <p className="social-publish-eyebrow">STEP 5 · EXPORT</p>
            <h2 id={titleId}>Ready for the next feed?</h2>
            <p className="social-publish-intro">Prepare the files, then upload in the platform yourself. Reelcraft does not connect or post to social accounts.</p>
          </div>
          <button className="social-publish-close" type="button" onClick={onClose} aria-label="Close share panel"><span aria-hidden="true">×</span></button>
        </header>

        <div className="social-publish-body">
          <section className="social-media-review" aria-label="Media preview">
            <div className="social-video-frame">
              {videoIsValid ? <video controls playsInline preload="metadata" src={videoUrl} aria-label="Completed video to share" /> : <p>No completed video is available.</p>}
            </div>
            <div className="social-media-meta"><span>Final video</span><strong>{formatDuration(durationSeconds)}</strong></div>
            <p className="social-review-disclaimer">Your device's share sheet lets you choose an installed app. Reelcraft does not log in to a social account or publish anything in the background.</p>
          </section>

          <div className="social-export-details">
            <section className="social-export-preset" aria-label="Export preset">
              <label htmlFor={`${titleId}-export-target`}>PREPARE FOR<select id={`${titleId}-export-target`} value={exportTarget} onChange={event => setExportTarget(event.target.value as ShortExportTarget)}>
                {shortExportTargets.map(target => <option key={target.label} value={target.label}>{target.label}</option>)}
              </select></label>
              <div className="social-export-preset-copy"><strong>Vertical 9:16 · 720p · H.264 MP4</strong><span>{targetFits === null ? "TikTok duration is account-specific; check the selected creator's live limit before posting." : targetFits ? `This ${formatDuration(durationSeconds)} video fits the listed ${exportTarget} duration guidance.` : `This ${formatDuration(durationSeconds)} video is longer than the listed ${formatDuration(targetLimitSeconds)} guidance for ${exportTarget}.`}</span><small>The destination selection tailors this checklist and upload notes; the MP4 remains the same.</small></div>
            </section>

            <section className="social-destinations" aria-label="Platform compatibility">
              <div className="social-section-heading"><h3>Platform fit &amp; setup notes</h3><span>Read before export</span></div>
              <div className="social-platform-list">
                {SOCIAL_PROVIDER_CAPABILITIES.map((provider) => {
                  const accountSpecificLimit = provider.id === "tiktok";
                  const tooLong = !accountSpecificLimit && durationSeconds > durationCap(provider.id);
                  return <article className={`social-platform-card${tooLong ? " is-blocked" : ""}`} key={provider.id}>
                    <span className={`social-fit-dot${tooLong || accountSpecificLimit ? " is-warning" : ""}`} aria-hidden="true" />
                    <span className="social-platform-copy">
                      <span className="social-platform-name">{provider.name} <span className="social-destination-name">· {provider.destination}</span></span>
                      <span className={`social-platform-status${tooLong || accountSpecificLimit ? " is-warning" : " is-ready"}`}>{accountSpecificLimit ? "Account-specific · check in TikTok" : tooLong ? `Over the listed ${formatDuration(durationCap(provider.id))} clip guidance` : "Duration fits the listed guidance"}</span>
                      <span className="social-capability">{provider.durationNote} {provider.approvalNote}</span>
                      <span className="social-source-links">{provider.sources.map((source, index) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.label}{index < provider.sources.length - 1 ? " · " : ""}<ArrowUpRight size={11} /></a>)}</span>
                    </span>
                  </article>;
                })}
              </div>
              <p className="social-readiness-note">Direct publishing remains off. YouTube is the first API integration candidate; Instagram needs Meta setup, and TikTok requires developer approval/audit. These downloads are a manual handoff while those prerequisites are unresolved.</p>
              {shareError && <p className="social-publish-error" role="status">{shareError}</p>}
            </section>
          </div>

          <section className="social-caption-section" aria-labelledby={`${titleId}-caption`}>
            <label htmlFor={`${titleId}-caption`}><h3 id={`${titleId}-caption`}>Caption to share</h3></label>
            <textarea id={`${titleId}-caption`} value={caption} onChange={(event) => onCaptionChange(event.target.value)} rows={4} maxLength={5000} placeholder="Write a caption to pass to your share app…" />
          </section>

          {exportTarget === "YouTube Shorts" && <section className="social-upload-title" aria-label="YouTube title">
            <label htmlFor={`${titleId}-upload-title`}>YouTube title</label>
            <input id={`${titleId}-upload-title`} value={uploadTitle} onChange={event => setUploadTitle(event.target.value.slice(0, 100))} maxLength={100} />
            <small>{uploadTitle.length}/100 characters · privacy must be reviewed in YouTube Studio.</small>
          </section>}

          <section className="social-upload-kit" aria-labelledby={`${titleId}-kit-title`}>
            <div className="social-kit-heading"><div><h3 id={`${titleId}-kit-title`}>Manual upload kit</h3><p>Download these alongside the MP4, then upload and review everything yourself.</p></div><span>No account connection</span></div>
            <div className="social-kit-actions">
              <button type="button" className="social-kit-button" onClick={downloadCaption} disabled={!caption.trim()}><FileText size={14} /> Caption .txt</button>
              <button type="button" className="social-kit-button" onClick={downloadSubtitles} disabled={!subtitleText}><FileText size={14} /> Subtitles .srt</button>
              <button type="button" className="social-kit-button" onClick={downloadMetadata}><Download size={14} /> Upload notes .json</button>
              <a className="social-kit-button social-kit-link" href={uploadDestinations[targetProviderId] ?? "https://www.youtube.com/"} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={14} /> Open {exportTarget}</a>
            </div>
            <small>{subtitleText ? "The SRT uses proportional timing from the narration script, not word-level alignment." : "Add narration to include an SRT subtitle file."} The MP4 is downloaded separately; uploading and posting happen only in the platform.</small>
          </section>
        </div>

        <footer className="social-publish-footer">
          <button type="button" className="social-secondary-button" onClick={onClose}>Close</button>
          <a className="social-secondary-button social-download-link" href={videoIsValid ? `${videoUrl}?download=1` : undefined} download={`${basename}-${targetProviderId}.mp4`} aria-disabled={!videoIsValid}><Download size={15} /> Download MP4</a>
          <button type="button" className="social-confirm-button" disabled={!videoIsValid || preparingShare} onClick={shareToDevice}>{preparingShare ? "Preparing video…" : <><Share2 size={15} /> Share to an app</>}</button>
        </footer>
      </section>
    </div>
  );
}
