import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  quote: { data: undefined as any, error: null as any, isLoading: false, isFetching: false, refetch: vi.fn() },
  status: { data: null as any, error: null as any, isLoading: false, isFetching: false, refetch: vi.fn() },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    rendering: {
      quote: { useQuery: () => state.quote },
      status: { useQuery: () => state.status },
      advance: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      start: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    studio: { getProject: { useQuery: () => ({ data: undefined }) } },
  },
}));

import { RenderPanel } from "../client/src/components/RenderPanel";
import { WorkflowJourney } from "../client/src/components/WorkflowJourney";

function panel() {
  return renderToStaticMarkup(createElement(RenderPanel, {
    projectId: 12, projectTitle: "Saved story", durationSeconds: 30,
    narrationEnabled: true, narrationVolume: 100, musicEnabled: true, musicVolume: 20,
    onReturnStoryboard: vi.fn(),
  }));
}

beforeEach(() => {
  state.quote.data = {
    allowed: true, availableCredits: 100, creditCost: 30, estimatedProviderCostUsd: 1,
    maxDurationSeconds: 60, reasons: [], quoteVersion: "a".repeat(64),
  };
  state.quote.error = null;
  state.quote.isFetching = false;
  state.quote.isLoading = false;
  state.status.data = null;
  state.status.error = null;
  state.status.isLoading = false;
  state.status.isFetching = false;
});

describe("render UI recovery and state visibility", () => {
  it("keeps active progress visible when a reserved balance cannot fund another render", () => {
    state.quote.data.allowed = false;
    state.quote.data.reasons = ["Insufficient balance"];
    state.status.data = { id: 1, status: "running", totalSegments: 3, completedSegments: 1, updatedAt: new Date().toISOString() };
    const html = panel();
    expect(html).toContain("1/3 video clips");
    expect(html).toContain("STEP 4 · RENDER");
    expect(html).not.toContain("This render needs a change first");
  });

  it("keeps completed output and the manual export action visible with insufficient balance", () => {
    state.quote.data.allowed = false;
    state.status.data = { id: 1, status: "completed", outputUrl: "/api/renderings/1/media", finalDurationSeconds: 30, billedCredits: 30 };
    const html = panel();
    expect(html).toContain("/api/renderings/1/media");
    expect(html).toContain("Export kit");
    expect(html).not.toContain("This render needs a change first");
  });

  it("shows a safe return and a cost-review retry on failed jobs", () => {
    state.status.data = { id: 1, status: "failed", errorMessage: "Provider unavailable" };
    const html = panel();
    expect(html).toContain("Your storyboard is safe");
    expect(html).toContain("Return to storyboard");
    expect(html).toContain("Review retry cost");
    expect(html).toContain("Provider unavailable");
    expect(html).not.toContain("Confirm &amp; render");
  });

  it("keeps the return action when a failed project's quote is blocked", () => {
    state.status.data = { id: 1, status: "failed", errorMessage: null };
    state.quote.data.allowed = false;
    state.quote.data.reasons = ["Insufficient balance"];
    const html = panel();
    expect(html).toContain("Return to storyboard");
    expect(html).toContain("Insufficient balance");
    expect(html).toMatch(/disabled=""[^>]*>.*Review retry cost/);
  });

  it("shows only authenticated quoted balance and blocks review while status is loading", () => {
    state.quote.data.availableCredits = 42;
    state.status.isLoading = true;
    const html = panel();
    expect(html).toContain("42 available");
    expect(html).toMatch(/disabled=""[^>]*>.*Review render cost/);
  });
});

describe("five-step journey cue", () => {
  it("marks one current step without pretending earlier stages are complete", () => {
    const html = renderToStaticMarkup(createElement(WorkflowJourney, { current: "Storyboard" }));
    expect(html.match(/<li/g)).toHaveLength(5);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain("Cost Review");
    expect(html).toContain("Export");
    expect(html).not.toContain("completed");
  });
});
