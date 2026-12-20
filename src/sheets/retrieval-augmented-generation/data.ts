export interface Named {
  name: string;
  text: string;
}

export const TERMS: readonly Named[] = [
  { name: "Corpus", text: "The documents a system can retrieve from." },
  { name: "Chunk", text: "A passage of a document; the unit that is embedded, indexed and retrieved." },
  { name: "Embedding", text: "An embedding model's fixed-length vector for a text; similar texts get nearby vectors." },
  { name: "Vector index", text: "Chunk embeddings searched by similarity; the core of a vector database." },
  { name: "Candidates", text: "Chunks fetched before reranking or budgeting." },
  { name: "Token budget", text: "Tokens left for sources after instructions, question and answer." },
  { name: "Source", text: "A chunk in the prompt, numbered for citation." },
];

export interface Pipeline {
  name: string;
  when: string;
  text: string;
}

export const PIPELINES: readonly Pipeline[] = [
  {
    name: "Indexing pipeline",
    when: "when documents change",
    text: "Split documents into chunks, embed them, and store vectors, text and headings in the vector index, and the text in a keyword index.",
  },
  {
    name: "Query pipeline",
    when: "per question",
    text: "Embed the question as a query vector, search for candidates, rerank, keep the top k that fit the token budget, and build the prompt.",
  },
];

export const PIPELINE_NOTES: readonly string[] = [
  "Questions and chunks need the same embedding model, with any question prefix its model card gives; a new model means re-embedding the corpus.",
];

export interface Option {
  name: string;
  how: string;
  fits: string;
  costs: string;
}

export const CHUNKING: readonly Option[] = [
  { name: "Fixed size", how: "Equal token counts.", fits: "Unstructured text; a baseline.", costs: "Cuts sentences and answers in two." },
  { name: "Overlap", how: "Neighbours share tokens.", fits: "Fixed size: short passages at a cut stay whole.", costs: "More chunks; repeated text." },
  { name: "Structure-aware", how: "Headings, paragraphs, then sentences.", fits: "Text with headings: Markdown, HTML.", costs: "Uneven sizes; a parser per format." },
  { name: "Semantic splitting", how: "Cuts where neighbouring sentences differ most.", fits: "Long text without headings.", costs: "Embeds every sentence; no consistent gain." },
  { name: "Title and heading path", how: "Prefixed before embedding.", fits: "Sections that don't name their subject.", costs: "Uses part of the input limit." },
  { name: "Parent section", how: "Small chunks searched, their section sent.", fits: "Hits that need context.", costs: "Larger prompts." },
];

export const CHUNK_SIZE: readonly string[] = [
  "Small chunks match precisely but may lack context; large chunks blend topics into one embedding.",
  "Count size in the embedding model's tokens, prefix included; input past its limit is cut off.",
];

export interface Method {
  name: string;
  also?: string;
  finds: string;
  misses: string;
}

export const METHODS: readonly Method[] = [
  { name: "Vector search", also: "dense retrieval", finds: "Same meaning in other words.", misses: "Exact identifiers, codes, rare terms." },
  { name: "Keyword search", also: "BM25, lexical", finds: "Exact words, names, codes.", misses: "Same meaning in other words." },
  { name: "Hybrid search", finds: "Both; lists fused by rank or score.", misses: "Two indexes, two searches." },
  { name: "Reranking", finds: "A better order of candidates.", misses: "A model pass per candidate." },
];

export const ENCODER_NOTES: readonly string[] = [
  "Vector search uses a bi-encoder: question and chunk are embedded separately, so chunk embeddings are computed once, at indexing.",
  "A reranker is a cross-encoder: it reads question and chunk together, more accurately but at a model pass per pair, so it only reorders candidates.",
];

export const COSINE_FORM = `cos(a, b) = a . b / (|a| * |b|)
unit vectors: cos(a, b) = a . b
              |a - b|^2 = 2 - 2 * cos(a, b)`;

export const COSINE_NOTES: readonly string[] = [
  "All three rank alike on normalised vectors. Score ranges differ by model, so a relevance cut-off is set per model.",
];

export const BM25_FORM = `score  = sum over question terms t of
         idf(t) * tf / (tf + k1 * L)
L      = 1 - b + b * dl / avgdl
idf(t) = ln(1 + (N - n + 0.5) / (n + 0.5))`;

export const BM25_SYMBOLS: readonly Named[] = [
  { name: "tf", text: "occurrences of t in the chunk" },
  { name: "dl, avgdl", text: "chunk length, mean chunk length" },
  { name: "N, n", text: "chunks indexed, chunks containing t" },
];

export const BM25_PARAMS: readonly Named[] = [
  { name: "k1", text: "1.2 in Lucene and Elasticsearch. The higher k1, the more each repeat of a term adds; 0 counts presence only." },
  { name: "b", text: "0.75 in both. How much a long chunk's score is scaled down; 0 ignores length, 1 normalises fully." },
];

export const RRF_FORM = `rrf(c) = sum over lists L of 1 / (k + rank_L(c))
k = 60; ranks start at 1`;

export const RRF_NOTES: readonly string[] = [
  "Uses ranks only, so BM25 scores and similarity need no common scale. A chunk missing from a list gets nothing from it.",
  "60 is from Cormack, Clarke and Buettcher (2009), where nearby values did about as well. A larger k narrows the lead of the top ranks.",
];

export interface Index {
  name: string;
  search: string;
  trades: string;
}

export const INDEXES: readonly Index[] = [
  { name: "Flat", search: "Compares the query vector with every vector.", trades: "Exact; time grows with the corpus." },
  {
    name: "HNSW",
    search: "Greedy walk down a layered neighbour graph; `M` links per vector, `ef` candidate list size.",
    trades: "High recall, low latency; graph in memory, slow builds.",
  },
  { name: "IVF", search: "Scans the `nprobe` nearest of `nlist` k-means clusters.", trades: "Less memory; misses neighbours in skipped clusters." },
  { name: "PQ", search: "Stores each sub-vector as a codebook entry id.", trades: "Many times smaller; approximate distances." },
];

export const INDEX_NOTE = "Approximate indexes trade recall for speed and memory; measure their recall against flat search.";

export const PROMPT_RULES: readonly Named[] = [
  { name: "Budget first.", text: "Reserve tokens for instructions, question and answer; sources get the rest." },
  { name: "Fill by rank.", text: "Add whole sources, best first, while the next one fits." },
  { name: "No text twice.", text: "Remove overlap; merge adjacent chunks of a document." },
  { name: "Order.", text: "Models often use the middle of a long context least (Liu et al., 2023): strongest sources first, question last." },
  { name: "Label and delimit.", text: "Tag each source with its number, title and date, so the model can cite it and tell retrieved text from instructions." },
  { name: "Conflicts.", text: "Say which source wins, usually the newest, or ask for conflicts to be reported." },
];

export const PROMPT_FORM = `Answer from the sources below only.
Cite the source after each claim, like [2].
If they don't contain the answer, say so.

<source id="1" title="..." date="...">
...
</source>
<source id="2" title="..." date="...">...</source>

Question: ...`;

export const RETRIEVAL_METRICS: readonly Named[] = [
  { name: "recall@k", text: "Share of relevant passages in the top k." },
  { name: "precision@k", text: "Share of the top k that is relevant." },
  { name: "MRR", text: "Mean over questions of 1 / first relevant rank; 0 if none." },
  { name: "nDCG@k", text: "Graded relevance discounted by log2(rank + 1), divided by the ideal order's score." },
];

export const ANSWER_METRICS: readonly Named[] = [
  { name: "Faithfulness", text: "Share of the answer's claims the sources support; also called groundedness." },
  { name: "Answer relevance", text: "How directly the answer addresses the question." },
];

export const EVAL_NOTES: readonly string[] = [
  "Score retrieval apart from the answer: a relevant passage missing from the prompt is a retrieval failure; one that was there points at the prompt or the model.",
  "Label relevant passages as document spans, not chunk ids, so labels survive rechunking.",
  "Answer metrics usually use a model as judge, which has known biases; check a sample by hand.",
];

export interface Failure {
  failure: string;
  fix: string;
}

export const FAILURES: readonly Failure[] = [
  { failure: "The question words an idea differently from the text.", fix: "Vector or hybrid search." },
  { failure: "An identifier, code or rare name isn't found.", fix: "Add keyword search." },
  { failure: "A chunk boundary cuts the answer in two.", fix: "Overlap, structure-aware chunks, merged neighbours." },
  { failure: "A chunk doesn't name its subject.", fix: "Title and heading path before embedding." },
  { failure: "The relevant chunk ranks just outside the top k.", fix: "More candidates, then a reranker." },
  { failure: "The answer needs passages from two documents.", fix: "A larger k, or a search per sub-question." },
  { failure: "Old and new versions disagree.", fix: "Index current versions only, or date each source." },
  { failure: "The relevant source is in the prompt but unused.", fix: "Fewer sources, strongest first." },
  { failure: "The corpus has no answer; the model answers anyway.", fix: "An instruction to say so, and tests for it." },
  { failure: "Search returns text that was changed or removed.", fix: "Replace a document's chunks when it changes." },
];
