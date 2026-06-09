import { createFileRoute } from "@tanstack/react-router";

type LengthId = "short" | "novelette" | "novella" | "novel" | "epic";

const LENGTH_CONFIG: Record<
  LengthId,
  { chapters: number; wordsPerChapter: number; label: string }
> = {
  short: { chapters: 4, wordsPerChapter: 800, label: "~3,000 words" },
  novelette: { chapters: 8, wordsPerChapter: 1500, label: "~12,000 words" },
  novella: { chapters: 14, wordsPerChapter: 1800, label: "~25,000 words" },
  novel: { chapters: 25, wordsPerChapter: 2000, label: "~50,000 words" },
  epic: { chapters: 40, wordsPerChapter: 2500, label: "~100,000 words" },
};

const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

async function callAI(
  apiKey: string,
  messages: Array<{ role: string; content: string }>,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(AI_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "google/gemini-3-flash-preview",
      messages,
      stream: true,
      max_tokens: 32000,
    }),
    signal,
  });
}

export const Route = createFileRoute("/api/generate-novel")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { idea, genre, length } = (await request.json()) as {
          idea: string;
          genre?: string;
          length?: LengthId;
        };

        if (!idea || typeof idea !== "string" || idea.trim().length < 3) {
          return new Response(JSON.stringify({ error: "Idea is required" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }

        const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
        if (!LOVABLE_API_KEY) {
          return new Response(
            JSON.stringify({ error: "LOVABLE_API_KEY not configured" }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }

        const cfg = LENGTH_CONFIG[length as LengthId] ?? LENGTH_CONFIG.short;
        const genreText = genre || "let the idea guide the genre";

        // Stream a custom SSE-compatible response that emits text deltas
        // matching the OpenAI delta format the client already parses.
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          async start(controller) {
            const emit = (text: string) => {
              const payload = JSON.stringify({
                choices: [{ delta: { content: text } }],
              });
              controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
            };
            const emitDone = () => {
              controller.enqueue(encoder.encode(`data: [DONE]\n\n`));
            };

            // Pipe an upstream OpenAI-style stream, capturing concatenated text.
            async function pipeUpstream(
              messages: Array<{ role: string; content: string }>,
              opts: { emitToClient: boolean } = { emitToClient: true },
            ): Promise<string> {
              const resp = await callAI(LOVABLE_API_KEY!, messages);
              if (!resp.ok || !resp.body) {
                const errTxt = await resp.text().catch(() => "");
                if (resp.status === 429) {
                  emit("\n\n_⚠️ Rate limit reached. Please try again shortly._\n");
                } else if (resp.status === 402) {
                  emit(
                    "\n\n_⚠️ AI credits exhausted. Add credits in Settings → Workspace → Usage._\n",
                  );
                } else {
                  console.error("AI gateway error:", resp.status, errTxt);
                  emit(`\n\n_⚠️ AI error (${resp.status})._\n`);
                }
                throw new Error(`AI error ${resp.status}`);
              }

              const reader = resp.body.getReader();
              const decoder = new TextDecoder();
              let buffer = "";
              let collected = "";
              let done = false;

              while (!done) {
                const { value, done: d } = await reader.read();
                if (d) break;
                buffer += decoder.decode(value, { stream: true });
                let nl: number;
                while ((nl = buffer.indexOf("\n")) !== -1) {
                  let line = buffer.slice(0, nl);
                  buffer = buffer.slice(nl + 1);
                  if (line.endsWith("\r")) line = line.slice(0, -1);
                  if (!line.startsWith("data: ")) continue;
                  const json = line.slice(6).trim();
                  if (json === "[DONE]") {
                    done = true;
                    break;
                  }
                  try {
                    const parsed = JSON.parse(json);
                    const delta = parsed.choices?.[0]?.delta?.content as
                      | string
                      | undefined;
                    if (delta) {
                      collected += delta;
                      if (opts.emitToClient) emit(delta);
                    }
                  } catch {
                    buffer = line + "\n" + buffer;
                    break;
                  }
                }
              }
              return collected;
            }

            try {
              // ============ Path A: short — one call, stream directly ============
              if (cfg.chapters <= 6) {
                const sysPrompt = `You are a masterful novelist with the literary craft of Murakami, the imagination of Le Guin, and the prose of Donna Tartt. Write a complete, immersive story based on the user's idea.

Requirements:
- Target length: ${cfg.label}, across ${cfg.chapters} chapters
- Genre influence: ${genreText}
- Format in markdown: a compelling title as # heading, then ## Chapter One, ## Chapter Two, etc.
- Include vivid sensory detail, real character interiority, breathing dialogue, and a satisfying arc.
- Open with a hook. Close with resonance.
- Output ONLY the story — no preamble, no notes.`;

                await pipeUpstream([
                  { role: "system", content: sysPrompt },
                  { role: "user", content: `Story idea: ${idea.trim()}` },
                ]);
                emitDone();
                controller.close();
                return;
              }

              // ============ Path B: long — outline + chapter-by-chapter ============

              // 1) Outline (silent — not streamed to client)
              const outlinerSys = `You are a master novelist's planning brain. Given an idea, produce a tight chapter-by-chapter outline for a novel.

Output ONLY valid JSON matching this shape, no prose, no markdown fences:
{
  "title": "string — evocative novel title",
  "premise": "string — 2-3 sentence elevated premise",
  "characters": [{"name":"string","role":"string","arc":"string"}],
  "chapters": [
    {"number": 1, "title": "string", "summary": "string — 4-6 sentences, what happens, who's there, what changes, ending hook"}
  ]
}

Rules:
- Exactly ${cfg.chapters} chapters.
- Each chapter must advance plot AND character; no filler.
- Build a clear three-act arc with rising tension, midpoint reversal, climax, and resonant resolution.
- Genre influence: ${genreText}.
- Aim for novel-scale scope (target ${cfg.label}).`;

              emit(`> _Outlining a ${cfg.chapters}-chapter manuscript..._\n\n`);

              const outlineRaw = await pipeUpstream(
                [
                  { role: "system", content: outlinerSys },
                  { role: "user", content: `Idea: ${idea.trim()}` },
                ],
                { emitToClient: false },
              );

              // Extract JSON
              let outline: {
                title: string;
                premise: string;
                characters: Array<{ name: string; role: string; arc: string }>;
                chapters: Array<{
                  number: number;
                  title: string;
                  summary: string;
                }>;
              };
              try {
                const cleaned = outlineRaw
                  .replace(/^```json\s*/i, "")
                  .replace(/^```\s*/i, "")
                  .replace(/```\s*$/i, "")
                  .trim();
                const start = cleaned.indexOf("{");
                const end = cleaned.lastIndexOf("}");
                outline = JSON.parse(cleaned.slice(start, end + 1));
              } catch (e) {
                console.error("Outline parse failed:", e, outlineRaw.slice(0, 500));
                emit(
                  "\n\n_⚠️ Failed to plan the novel structure. Try again._\n",
                );
                emitDone();
                controller.close();
                return;
              }

              // 2) Emit title block
              emit(`# ${outline.title}\n\n`);
              emit(`> _${outline.premise}_\n\n`);

              // 3) Generate chapters sequentially. Maintain rolling context.
              const writerSysBase = `You are a masterful novelist with the literary craft of Murakami, the imagination of Le Guin, and the prose of Donna Tartt. You are writing one chapter of a longer novel.

Title: ${outline.title}
Premise: ${outline.premise}
Genre: ${genreText}
Main characters:
${outline.characters
  .map((c) => `- ${c.name} (${c.role}): ${c.arc}`)
  .join("\n")}

Full chapter outline (for continuity):
${outline.chapters
  .map((c) => `Chapter ${c.number} — ${c.title}: ${c.summary}`)
  .join("\n")}

Style:
- Show, don't tell. Vivid sensory detail. Interiority. Dialogue that breathes.
- Strong, specific verbs. No clichés.
- Continuity is paramount — honor what came before.
- Target ${cfg.wordsPerChapter} words for this chapter.
- Output ONLY the chapter prose in markdown, beginning with "## Chapter N — Title". No preamble.`;

              let runningSummary = "";

              for (const ch of outline.chapters) {
                const userPrompt = `Write Chapter ${ch.number}: "${ch.title}".

Beat to hit (do not copy verbatim — dramatize it):
${ch.summary}

${
  runningSummary
    ? `Story so far (compressed): ${runningSummary}\n\n`
    : ""
}Now write the chapter. Begin with the heading "## Chapter ${ch.number} — ${ch.title}".`;

                emit("\n\n");
                await pipeUpstream([
                  { role: "system", content: writerSysBase },
                  { role: "user", content: userPrompt },
                ]);

                // Update running summary so subsequent chapters stay coherent
                // without ballooning the prompt.
                runningSummary =
                  runningSummary +
                  ` Ch${ch.number}: ${ch.summary.replace(/\s+/g, " ").trim()}`;
                if (runningSummary.length > 4000) {
                  runningSummary = runningSummary.slice(-4000);
                }
              }

              emitDone();
              controller.close();
            } catch (err) {
              console.error("Novel generation failed:", err);
              try {
                emitDone();
              } catch {}
              controller.close();
            }
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
          },
        });
      },
    },
  },
});
