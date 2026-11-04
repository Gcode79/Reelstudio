import "./WorkflowJourney.css";

const steps = ["Brief", "Storyboard", "Cost Review", "Render", "Export"] as const;
export type WorkflowStep = (typeof steps)[number];

export function WorkflowJourney({ current }: { current: WorkflowStep }) {
  return (
    <ol className="workflow-journey" aria-label="Video creation steps">
      {steps.map((step, index) => (
        <li key={step} aria-current={step === current ? "step" : undefined}>
          <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          <strong>{step}</strong>
        </li>
      ))}
    </ol>
  );
}
