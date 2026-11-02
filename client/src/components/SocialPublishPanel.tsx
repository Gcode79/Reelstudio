import { useEffect, useId, useState } from "react";
import { ArrowUpRight, Download, Share2 } from "lucide-react";
import { SOCIAL_PROVIDER_CAPABILITIES } from "../../../shared/social";
import "./SocialPublishPanel.css";

export interface SocialPublishPanelProps {
  videoUrl: string;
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
  if (providerId === "pinterest") return 15 * 60;
  if (providerId === "tiktok") return 10 * 60;
  return 20 * 60;
}

export function SocialPublishPanel({
  videoUrl,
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
  const targetProviderId = shortExportTargets.find(target => target.label === exportTarget)?.providerId ?? "tiktok";
  const targetLimitSeconds = durationCap(targetProviderId);
  const targetFits = targetProviderId === "tiktok" ? null : durationSeconds <= targetLimitSeconds;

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
        return new File([blob], "reelcraft-short.mp4", { type: "video/mp4" });
      })
      .then(file => { if (!cancelled) setShareFile(file); })
      .catch(error => { if (!cancelled) setShareError(error instanceof Error ? error.message : "The video could not be prepared for sharing."); })
      .finally(() => { if (!cancelled) setPreparingShare(false); });
    return () => { cancelled = true; };
  }, [videoIsValid, videoUrl]);

  function shareToDevice() {
    if (shareFile && navigator.share && navigator.canShare?.({ files: [shareFile] })) {
      void navigator.share({ files: [shareFile], title: `Reelcraft · ${exportTarget}`, text: caption || undefined }).catch(error => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setShareError("The device share sheet did not open. Download the MP4 to continue.");
      });
      return;
    }
    window.location.assign(`${videoUrl}?download=1`);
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
            <p className="social-publish-eyebrow">SHARE YOUR SHORT</p>
            <h2 id={titleId}>Ready for the next feed?</h2>
            <p className="social-publish-intro">Review the export, then hand it off to an app on your device or download the MP4.</p>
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

          <section className="social-export-preset" aria-label="Export preset">
            <label htmlFor={`${titleId}-export-target`}>PREPARE FOR<select id={`${titleId}-export-target`} value={exportTarget} onChange={event => setExportTarget(event.target.value as ShortExportTarget)}>
              {shortExportTargets.map(target => <option key={target.label} value={target.label}>{target.label}</option>)}
            </select></label>
            <div className="social-export-preset-copy"><strong>Vertical 9:16 · 720p · H.264 MP4</strong><span>{targetFits === null ? "TikTok duration is account-specific; check the selected creator's live limit before posting." : targetFits ? `This ${formatDuration(durationSeconds)} video fits the listed ${exportTarget} duration guidance.` : `This ${formatDuration(durationSeconds)} video is longer than the listed ${formatDuration(targetLimitSeconds)} guidance for ${exportTarget}.`}</span><small>The current MP4 is universal for the three Shorts/Reels feeds; the destination selection only tailors this checklist and share title.</small></div>
          </section>

          <section className="social-destinations" aria-label="Platform compatibility">
            <div className="social-section-heading"><h3>Platform fit &amp; setup notes</h3><span>Read before export</span></div>
            <div className="social-platform-list">
              {SOCIAL_PROVIDER_CAPABILITIES.map((provider) => {
                const tooLong = durationSeconds > durationCap(provider.id);
                return <article className={`social-platform-card${tooLong ? " is-blocked" : ""}`} key={provider.id}>
                  <span className={`social-fit-dot${tooLong ? " is-warning" : ""}`} aria-hidden="true" />
                  <span className="social-platform-copy">
                    <span className="social-platform-name">{provider.name} <span className="social-destination-name">· {provider.destination}</span></span>
                    <span className={`social-platform-status${tooLong ? " is-warning" : " is-ready"}`}>{tooLong ? `Over the typical ${formatDuration(durationCap(provider.id))} clip cap` : "Duration fits the listed cap"}</span>
                    <span className="social-capability">{provider.durationNote} {provider.approvalNote}</span>
                    <span className="social-source-links">{provider.sources.map((source, index) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.label}{index < provider.sources.length - 1 ? " · " : ""}<ArrowUpRight size={11} /></a>)}</span>
                  </span>
                </article>;
              })}
            </div>
            <p className="social-readiness-note">Direct account publishing is not configured. Each platform requires its own developer app, account permissions, and often app review or audit. A device share is the simple route for this version; the final account selection and post happen in the social app.</p>
            {shareError && <p className="social-publish-error" role="status">{shareError}</p>}
          </section>

          <section className="social-caption-section" aria-labelledby={`${titleId}-caption`}>
            <label htmlFor={`${titleId}-caption`}><h3 id={`${titleId}-caption`}>Caption to share</h3></label>
            <textarea id={`${titleId}-caption`} value={caption} onChange={(event) => onCaptionChange(event.target.value)} rows={4} maxLength={5000} placeholder="Write a caption to pass to your share app…" />
          </section>
        </div>

        <footer className="social-publish-footer">
          <button type="button" className="social-secondary-button" onClick={onClose}>Close</button>
          <a className="social-secondary-button social-download-link" href={videoIsValid ? `${videoUrl}?download=1` : undefined} download={`reelcraft-${targetProviderId}-short.mp4`} aria-disabled={!videoIsValid}><Download size={15} /> Download MP4</a>
          <button type="button" className="social-confirm-button" disabled={!videoIsValid || preparingShare} onClick={shareToDevice}>{preparingShare ? "Preparing video…" : <><Share2 size={15} /> Share to an app</>}</button>
        </footer>
      </section>
    </div>
  );
}
