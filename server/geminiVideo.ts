const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_VIDEO_MODEL = "gemini-omni-1.1-flash";
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
export const GEMINI_MUSIC_MODEL = "lyria-3.5";
export const GEMINI_TEXT_MODEL = "gemini-3.8-flash";

export type GeminiMediaContent = {
  type?: string;
  mime_type?: string;
  mimeType?: string;
  uri?: string;
  data?: string;
  text?: string;
};

export type GeminiInteraction = {
  id: string;
  status: string;
  error?: { message?: string; code?: string };
  steps?: Array<{ type?: string; content?: GeminiMediaContent[] }>;
  output_video?: GeminiMediaContent;
  outputVideo?: GeminiMediaContent;
  output_audio?: GeminiMediaContent;
  outputAudio?: GeminiMediaContent;
  output_text?: string;
  outputText?: string;
};

export class GeminiApiError extends Error {
  constructor(message: string, readonly statusCode?: number) {
    super(message);
    this.name = "GeminiApiError";
  }
}

function apiKey() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new GeminiApiError("Gemini generation is not configured for this project.");
  return key;
}

function authHeaders() {
  return { "x-goog-api-key": apiKey() };
}

async function jsonRequest<T>(url: string, init: RequestInit = {}, timeoutMs = 45_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...authHeaders(),
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new GeminiApiError("The Gemini service could not be reached. Please try again.");
  }
  const payload = await response.json().catch(() => ({})) as {
    error?: { message?: string };
    [key: string]: unknown;
  };
  if (!response.ok) {
    const message = typeof payload.error?.message === "string"
      ? payload.error.message.slice(0, 420)
      : `Gemini API returned HTTP ${response.status}.`;
    throw new GeminiApiError(message, response.status);
  }
  return payload as T;
}

export async function createGeminiVideo(prompt: string, previousInteractionId?: string): Promise<GeminiInteraction> {
  return jsonRequest<GeminiInteraction>(`${GEMINI_API_ROOT}/interactions`, {
    method: "POST",
    body: JSON.stringify({
      model: GEMINI_VIDEO_MODEL,
      input: prompt,
      ...(previousInteractionId ? { previous_interaction_id: validateInteractionId(previousInteractionId) } : {}),
      background: true,
      store: true,
      response_format: {
        type: "video",
        aspect_ratio: "9:16",
        resolution: "720p",
        delivery: "uri",
      },
    }),
  });
}

export async function createGeminiSpeech(script: string, voice: string, style: string): Promise<GeminiInteraction> {
  const trimmedScript = script.trim();
  if (!trimmedScript || trimmedScript.length > 5_000) throw new GeminiApiError("Narration must contain between 1 and 5,000 characters.");
  return jsonRequest<GeminiInteraction>(`${GEMINI_API_ROOT}/interactions`, {
    method: "POST",
    body: JSON.stringify({
      model: GEMINI_TTS_MODEL,
      input: [{
        type: "user_input",
        content: [{
          type: "text",
          text: trimmedScript,
          annotations: [{ type: "speech_metadata", style: style.slice(0, 64) }],
        }],
      }],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice }] },
      background: true,
      store: true,
    }),
  });
}

export async function createGeminiMusic(prompt: string): Promise<GeminiInteraction> {
  const trimmedPrompt = prompt.trim();
  if (!trimmedPrompt || trimmedPrompt.length > 2_000) throw new GeminiApiError("The soundtrack brief must contain between 1 and 2,000 characters.");
  return jsonRequest<GeminiInteraction>(`${GEMINI_API_ROOT}/interactions`, {
    method: "POST",
    body: JSON.stringify({
      model: GEMINI_MUSIC_MODEL,
      input: trimmedPrompt,
      response_format: { type: "audio" },
      background: true,
      store: true,
    }),
  });
}

export async function createGeminiText(prompt: string): Promise<GeminiInteraction> {
  return jsonRequest<GeminiInteraction>(`${GEMINI_API_ROOT}/interactions`, {
    method: "POST",
    body: JSON.stringify({ model: GEMINI_TEXT_MODEL, input: prompt, store: false }),
  });
}

function validateInteractionId(interactionId: string) {
  if (!/^[A-Za-z0-9_-]{8,191}$/.test(interactionId)) throw new GeminiApiError("Gemini returned an invalid interaction identifier.");
  return interactionId;
}

export async function getGeminiInteraction(interactionId: string): Promise<GeminiInteraction> {
  return jsonRequest<GeminiInteraction>(`${GEMINI_API_ROOT}/interactions/${encodeURIComponent(validateInteractionId(interactionId))}`);
}

export function getVideoContent(interaction: GeminiInteraction): GeminiMediaContent | undefined {
  const direct = interaction.output_video ?? interaction.outputVideo;
  if (direct) return direct;
  for (const step of interaction.steps ?? []) {
    for (const content of step.content ?? []) {
      if (content.type === "video" || content.mime_type?.startsWith("video/") || content.mimeType?.startsWith("video/")) return content;
    }
  }
  return undefined;
}

export function getAudioContent(interaction: GeminiInteraction): GeminiMediaContent | undefined {
  const direct = interaction.output_audio ?? interaction.outputAudio;
  if (direct) return direct;
  for (const step of interaction.steps ?? []) {
    for (const content of step.content ?? []) {
      if (content.type === "audio" || content.mime_type?.startsWith("audio/") || content.mimeType?.startsWith("audio/")) return content;
    }
  }
  return undefined;
}

export function getTextOutput(interaction: GeminiInteraction): string {
  const direct = interaction.output_text ?? interaction.outputText;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const parts = (interaction.steps ?? [])
    .filter(step => step.type === "model_output")
    .flatMap(step => step.content ?? [])
    .filter(content => content.type === "text" && typeof content.text === "string")
    .map(content => content.text!.trim())
    .filter(Boolean);
  if (!parts.length) throw new GeminiApiError("Gemini returned no text output.");
  return parts.join("\n");
}

function validateGoogleUri(uri: string): URL {
  let parsed: URL;
  try { parsed = new URL(uri); } catch { throw new GeminiApiError("Gemini returned an invalid media URI."); }
  if (parsed.protocol !== "https:" || parsed.hostname !== "generativelanguage.googleapis.com") {
    throw new GeminiApiError("Gemini returned media on an unexpected host.");
  }
  if (!/^\/v1beta\/files\/[A-Za-z0-9_-]+(?::download)?$/.test(parsed.pathname)) throw new GeminiApiError("Gemini returned an unsupported media path.");
  return parsed;
}

export function geminiFileId(uri: string): string | undefined {
  const parsed = validateGoogleUri(uri);
  return parsed.pathname.match(/\/files\/([A-Za-z0-9_-]+)/)?.[1];
}

export async function getGeminiFileState(fileId: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{1,191}$/.test(fileId)) throw new GeminiApiError("Gemini returned an invalid file identifier.");
  const file = await jsonRequest<{ state?: string | { name?: string } }>(`${GEMINI_API_ROOT}/files/${encodeURIComponent(fileId)}`);
  if (typeof file.state === "string") return file.state;
  return file.state?.name ?? "UNKNOWN";
}

export async function downloadGeminiMedia(uri: string, maxBytes: number): Promise<Buffer> {
  const fileId = geminiFileId(uri);
  if (!fileId) throw new GeminiApiError("Gemini returned an invalid media file identifier.");
  let response: Response;
  try {
    response = await fetch(`${GEMINI_API_ROOT}/files/${encodeURIComponent(fileId)}:download?alt=media`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new GeminiApiError("The generated media file could not be downloaded.");
  }
  if (!response.ok) throw new GeminiApiError(`Gemini media download returned HTTP ${response.status}.`, response.status);
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) throw new GeminiApiError("The generated media file exceeds this project's size limit.");
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > maxBytes) throw new GeminiApiError("Gemini returned an empty or oversized media file.");
  return data;
}

export function decodeInlineMedia(content: GeminiMediaContent, maxBytes: number): Buffer {
  if (typeof content.data !== "string" || content.data.length < 8) throw new GeminiApiError("Gemini returned no inline media data.");
  const data = Buffer.from(content.data, "base64");
  if (!data.length || data.length > maxBytes) throw new GeminiApiError("Gemini returned an empty or oversized media file.");
  return data;
}
