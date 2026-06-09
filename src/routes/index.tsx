import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef } from "react";
import ReactMarkdown from "react-markdown";
import { BookOpen, Feather, Loader2, Download, Sparkles } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Index,
});

const GENRES = [
  "Literary",
  "Sci-Fi",
  "Fantasy",
  "Mystery",
  "Romance",
  "Horror",
  "Thriller",
];

const LENGTHS = [
  { id: "short", label: "Short Story", words: "~3k words" },
  { id: "novelette", label: "Novelette", words: "~12k words" },
  { id: "novella", label: "Novella", words: "~25k words" },
  { id: "novel", label: "Novel", words: "~50k words" },
  { id: "epic", label: "Epic", words: "~100k words" },
];

function Index() {
  const [idea, setIdea] = useState("");
  const [genre, setGenre] = useState("Literary");
  const [length, setLength] = useState("novella");
  const [novel, setNovel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const novelRef = useRef<HTMLDivElement>(null);

  async function generate() {
    if (idea.trim().length < 3) {
      setError("Give me a little more to work with.");
      return;
    }
    setError(null);
    setNovel("");
    setLoading(true);

    try {
      const resp = await fetch("/api/generate-novel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, genre, length }),
      });

      if (!resp.ok || !resp.body) {
        const data = await resp.json().catch(() => ({ error: "Failed" }));
        throw new Error(data.error || "Failed to generate");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      let text = "";

      while (!done) {
        const { value, done: d } = await reader.read();
        if (d) break;
        buffer += decoder.decode(value, { stream: true });
        let i: number;
        while ((i = buffer.indexOf("\n")) !== -1) {
          let line = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (!line.startsWith("data: ")) continue;
          const json = line.slice(6).trim();
          if (json === "[DONE]") {
            done = true;
            break;
          }
          try {
            const parsed = JSON.parse(json);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              text += delta;
              setNovel(text);
              novelRef.current?.scrollTo({
                top: novelRef.current.scrollHeight,
                behavior: "smooth",
              });
            }
          } catch {
            buffer = line + "\n" + buffer;
            break;
          }
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  function download() {
    const blob = new Blob([novel], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "novel.md";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-background bg-grain">
      <div className="mx-auto max-w-6xl px-6 py-10">
        {/* Header */}
        <header className="flex items-center justify-between mb-12">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Feather className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold leading-none">Quill</h1>
              <p className="text-xs text-muted-foreground mt-1">
                An idea, a novel, instantly.
              </p>
            </div>
          </div>
          <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Powered by AI
          </div>
        </header>

        <div className="grid lg:grid-cols-[420px_1fr] gap-8">
          {/* Composer */}
          <aside className="space-y-6">
            <div>
              <h2 className="text-4xl md:text-5xl font-semibold leading-tight">
                Whisper an idea.
                <br />
                <span className="italic text-primary">Receive a novel.</span>
              </h2>
              <p className="mt-4 text-muted-foreground">
                One sentence is enough. A paragraph is luxury. Your story will
                arrive on the page beside you.
              </p>
            </div>

            <div className="space-y-4 rounded-lg border border-border bg-card p-5">
              <div>
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Your idea
                </label>
                <textarea
                  value={idea}
                  onChange={(e) => setIdea(e.target.value)}
                  rows={5}
                  maxLength={1000}
                  placeholder="A lighthouse keeper who begins receiving letters from her future self..."
                  className="mt-2 w-full resize-none rounded-md bg-background border border-input px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring placeholder:text-muted-foreground/60"
                />
              </div>

              <div>
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Genre
                </label>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {GENRES.map((g) => (
                    <button
                      key={g}
                      onClick={() => setGenre(g)}
                      className={`px-2.5 py-1 text-xs rounded-full border transition ${
                        genre === g
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border text-muted-foreground hover:text-foreground hover:border-foreground/40"
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Length
                </label>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {LENGTHS.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => setLength(l.id)}
                      className={`rounded-md border p-2.5 text-left transition ${
                        length === l.id
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-foreground/40"
                      }`}
                    >
                      <div className="text-xs font-medium">{l.label}</div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {l.words}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="text-xs text-destructive">{error}</p>
              )}

              <button
                onClick={generate}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Writing your novel...
                  </>
                ) : (
                  <>
                    <Feather className="h-4 w-4" />
                    Write the Novel
                  </>
                )}
              </button>
            </div>
          </aside>

          {/* Manuscript */}
          <main>
            <div className="relative h-[80vh] rounded-lg border border-border bg-[var(--paper)] shadow-2xl overflow-hidden">
              <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-5 py-3 border-b border-black/10 bg-[var(--paper)]/95 backdrop-blur">
                <div className="flex items-center gap-2 text-[var(--ink)]/70">
                  <BookOpen className="h-4 w-4" />
                  <span className="text-xs uppercase tracking-widest">
                    Manuscript
                  </span>
                </div>
                {novel && !loading && (
                  <button
                    onClick={download}
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--ink)]/70 hover:text-[var(--ink)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .md
                  </button>
                )}
              </div>

              <div
                ref={novelRef}
                className="h-full overflow-y-auto px-8 md:px-16 lg:px-24 pt-20 pb-12"
              >
                {!novel && !loading && (
                  <div className="flex h-full flex-col items-center justify-center text-center text-[var(--ink)]/50">
                    <BookOpen className="h-12 w-12 mb-4 opacity-30" />
                    <p className="prose-novel text-lg italic">
                      A blank page awaits your idea.
                    </p>
                  </div>
                )}

                {(loading && !novel) && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-[var(--ink)]/60">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <p className="text-sm italic">Dipping the quill...</p>
                  </div>
                )}

                {novel && (
                  <article className="prose-novel max-w-2xl mx-auto">
                    <ReactMarkdown>{novel}</ReactMarkdown>
                    {loading && (
                      <span className="inline-block w-2 h-5 bg-[var(--ink)] animate-pulse align-middle ml-1" />
                    )}
                  </article>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
