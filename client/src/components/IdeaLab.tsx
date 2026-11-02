import { useState, type FormEvent } from "react";
import { ArrowUpRight, Check, Clapperboard, Lightbulb, LoaderCircle, Sparkles } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { getFormatById, VIRAL_FORMATS } from "@shared/viralFormats";
import "./IdeaLab.css";

export interface IdeaLabIdea {
  title: string;
  hook: string;
  outline: string[];
  payoff: string;
  cta: string;
  formatId: string;
  visualStyle: string;
}

interface IdeaLabProps {
  onUseIdea?: (idea: IdeaLabIdea) => void;
  availableStyles?: string[];
}

const platforms = ["TikTok", "Instagram Reels", "YouTube Shorts"] as const;

export default function IdeaLab({ onUseIdea, availableStyles = ["cinematic", "stop-motion", "illustrated", "documentary"] }: IdeaLabProps) {
  const [nicheAudience, setNicheAudience] = useState("");
  const [topicProduct, setTopicProduct] = useState("");
  const [campaignGoal, setCampaignGoal] = useState("");
  const [platform, setPlatform] = useState<(typeof platforms)[number]>("TikTok");
  const brainstorm = trpc.ideation.brainstorm.useMutation();
  const sourceLinks = [...new Set(VIRAL_FORMATS.map(format => format.sourceUrl))];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    brainstorm.mutate({ nicheAudience, topicProduct, campaignGoal, platform, availableStyles });
  }

  return (
    <main className="idea-lab" aria-labelledby="idea-lab-title">
      <header className="il-hero">
        <div className="il-orb" aria-hidden="true"><Sparkles size={24} /></div>
        <div><p className="il-kicker">YOUR SHORT-FORM STARTING POINT</p><h1 id="idea-lab-title">Brainstorm <em>Lab</em></h1>
          <p className="il-intro">Turn what you know about your audience into a few story directions worth exploring.</p></div>
        <span className="il-badge"><Lightbulb size={15} /> CREATIVE WORKSHOP</span>
      </header>

      <section className="il-layout" aria-label="Idea brief and generated concepts">
        <form className="il-form" onSubmit={submit}>
          <div className="il-section-title"><span>01</span><div><h2>Set your brief</h2><p>A little context makes each idea more specific.</p></div></div>
          <label htmlFor="il-audience">Niche &amp; audience</label>
          <input id="il-audience" value={nicheAudience} onChange={event => setNicheAudience(event.target.value)} minLength={2} maxLength={240} required placeholder="e.g. first-time home gardeners" />
          <label htmlFor="il-topic">Topic or product</label>
          <input id="il-topic" value={topicProduct} onChange={event => setTopicProduct(event.target.value)} minLength={2} maxLength={240} required placeholder="e.g. a compact indoor herb kit" />
          <label htmlFor="il-goal">Campaign goal</label>
          <input id="il-goal" value={campaignGoal} onChange={event => setCampaignGoal(event.target.value)} minLength={2} maxLength={240} required placeholder="e.g. introduce the product to new customers" />
          <label htmlFor="il-platform">Platform</label>
          <select id="il-platform" value={platform} onChange={event => setPlatform(event.target.value as (typeof platforms)[number])}>{platforms.map(item => <option key={item}>{item}</option>)}</select>
          <button className="il-submit" type="submit" disabled={brainstorm.isPending}>
            {brainstorm.isPending ? <><LoaderCircle size={17} className="il-spin" /> Shaping ideas…</> : <><Sparkles size={17} /> Generate ideas</>}
          </button>
          <p className="il-privacy">Your audience, topic/product, goal, and platform are sent to Google Gemini using the configured API key; usage may be billable to that key's owner and Google's retention policies apply. Reelcraft does not save the brief as a project unless you choose an idea.</p>
        </form>

        <section className="il-results" aria-live="polite" aria-busy={brainstorm.isPending}>
          {brainstorm.error && <div className="il-error" role="alert">{brainstorm.error.message}</div>}
          {!brainstorm.data && !brainstorm.isPending && !brainstorm.error && <div className="il-empty"><div className="il-empty-icon"><Clapperboard size={25} /></div><h2>Your next idea starts here</h2><p>Fill in the brief to get tailored hooks, story beats, payoffs, and visual directions.</p><span>Ideas are creative prompts—not performance predictions.</span></div>}
          {brainstorm.isPending && <div className="il-empty"><LoaderCircle className="il-spin" size={28} /><h2>Connecting the dots</h2><p>Putting your brief together with a documented story pattern.</p></div>}
          {brainstorm.data && <div className="il-idea-list"><div className="il-results-heading"><div><p className="il-kicker">A FEW DIRECTIONS TO EXPLORE</p><h2>Fresh from the lab</h2></div><span>{brainstorm.data.ideas.length} ideas</span></div>
            {brainstorm.data.ideas.map((idea, index) => {
              const format = getFormatById(idea.formatId);
              const adapted: IdeaLabIdea = { title: idea.title, hook: idea.hook, outline: idea.outline, payoff: idea.payoff, cta: idea.cta, formatId: idea.formatId, visualStyle: idea.visualStyle };
              return <article className="il-idea-card" key={`${idea.formatId}-${index}`}>
                <div className="il-card-top"><span className="il-card-index">0{index + 1}</span><span className="il-style-tag">{idea.visualStyle}</span></div>
                <h3>{idea.title}</h3>
                <div className="il-detail"><span>THE HOOK</span><p>“{idea.hook}”</p></div>
                <div className="il-detail"><span>BEAT OUTLINE</span><ol>{idea.outline.map((beat, beatIndex) => <li key={beatIndex}>{beat}</li>)}</ol></div>
                <div className="il-payoff"><span>PAYOFF</span><p>{idea.payoff}</p></div>
                <div className="il-detail"><span>CALL TO ACTION</span><p>{idea.cta}</p></div>
                <div className="il-format"><Check size={14} /><span>{format?.name ?? "Documented format"}</span><span className="il-duration">{format ? `${format.durationSeconds.min}–${format.durationSeconds.max}s` : "Short-form"}</span></div>
                {onUseIdea && <button className="il-use" type="button" onClick={() => onUseIdea(adapted)}>Use this idea <ArrowUpRight size={15} /></button>}
              </article>;
            })}
          </div>}
        </section>
      </section>

      <footer className="il-evidence"><div><strong>Built on documented creative patterns</strong><p>Format fit can help structure a story; it is not a reach guarantee. No live trend discovery or performance metrics are used.</p></div>
        <nav aria-label="Format pattern sources">{sourceLinks.map(url => <a key={url} href={url} target="_blank" rel="noreferrer">{url.includes("tiktok") ? "TikTok Creative Codes" : url.includes("facebook") ? "Meta Reels best practices" : "YouTube Shorts guide"}<ArrowUpRight size={12} /></a>)}</nav>
      </footer>
    </main>
  );
}
