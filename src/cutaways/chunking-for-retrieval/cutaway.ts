import type { Cutaway } from "../kit/types";
import type { RagPreset } from "../rag/preset";

export const cutaway: Cutaway<RagPreset> = {
  slug: "chunking-for-retrieval",
  title: "Chunking documents for retrieval",
  summary: "How documents are split into chunks for retrieval, how cut points and chunk size change what a search finds, and what headers and parent sections add.",
  topics: ["llm"],
  series: "rag",
  order: 2,
  intro: [
    "Chunking splits the documents of a corpus into chunks, the passages that an embedding model turns into vectors, called embeddings, and that a search returns one at a time. A search can only return whole chunks, so where the cuts fall decides whether an answer reaches the prompt in one piece, and the chunk size decides how much unrelated text comes with it. Sizes are counted in tokens, the units a model reads.",
    "Chunkers differ in where they cut and in what they add around a chunk. Fixed-size chunking cuts after a set number of tokens, and structure-aware chunking cuts at headings and paragraphs. Either can add overlap between neighbouring chunks, a header that names the document and section, or a link to a parent section that is returned in place of the chunk.",
    "The example corpus is the help centre of a venue that sells tickets.",
  ],
  visual: { label: "Corpus, vector index, ranking and prompt" },
  sections: [
    {
      id: "fixed-size",
      title: "Fixed-size chunks",
      body: [
        "Fixed-size chunking cuts each document after a set number of tokens, or at the last word boundary before it so that no word is split. It works on any text without parsing it, and every chunk has the same size except the last of each document, which holds the remainder. Chunks of a known size stay under the embedding model's input limit, the most tokens it reads at once, and the k chunks a search returns take a predictable share of the prompt. The original RAG system retrieved from Wikipedia split this way, into disjoint passages of 100 words (Lewis et al., 2020).",
        "Because the cuts ignore the content, a [[boundary|boundary]] falls wherever the count runs out, which can be inside a sentence or a list of steps, and the two halves become separate chunks with their own embeddings and ranks. When only one of them is among the k returned, the prompt holds [[relevant|part of the answer]].",
      ],
      preset: { question: "transfer", chunking: "fixed-200", k: 1, emphasis: "corpus" },
    },
    {
      id: "overlap",
      title: "Overlap between chunks",
      body: [
        "[[overlap|Overlap]] starts each chunk a set number of tokens before the previous one ends, so the text around every boundary appears in two chunks. A passage that crosses a boundary then fits whole into the later chunk, as long as the part before the boundary is no longer than the overlap. The cost is more chunks for the same text, and repeated text in the prompt when neighbouring chunks are both retrieved, unless the prompt builder removes it. OpenAI's vector stores default to 800-token chunks with 400 tokens of overlap, which doubles the number of chunks.",
        "Overlap gives the passage a chunk that holds all of it, but the ranking decides which chunk is retrieved. Each chunk is embedded as a whole, so the neighbour that holds [[rank:1|part of the passage]] can rank above the chunk that holds all of it, and a small k then returns the part. In Chroma's chunking evaluation, less overlap scored better on a measure that penalises redundant retrieved text, while with one of the two embedding models tested, an overlap of half the chunk size raised recall, the share of the relevant text that was retrieved.",
      ],
      preset: { question: "transfer", chunking: "fixed-200-overlap", k: 1, emphasis: "corpus" },
    },
    {
      id: "structure",
      title: "Splitting at headings and paragraphs",
      body: [
        "Structure-aware chunking cuts at the document's headings and paragraphs instead of at a token count. Each section under a heading becomes one chunk if it fits a maximum size. A longer section is split into runs of whole paragraphs, list items and table rows that fit the maximum, and a single block that is still too long is cut at sentences, then at a token count. A heading stays with the block that follows it, since a heading alone gives the embedding little to match. Headings mark where the author changed topic, so a chunk that follows them usually holds one topic, and an answer inside a section that fits the maximum stays in [[chunk|one chunk]].",
        "The cost is uneven sizes and a dependency on markup. A one-line section becomes a short chunk with little text to match on, and the cut points come from a parser that has to recognise headings, lists and tables, which text extracted from a PDF may not mark at all. LangChain's recursive splitter works without a parser by filling chunks up to a size limit and cutting at paragraph breaks where it can, then at line breaks, then at spaces. Semantic chunking cuts between sentences whose embeddings differ by more than a threshold; it costs an embedding per sentence at indexing time, and Qu et al. (2024) found that cost wasn't matched by consistent gains over fixed-size chunks.",
      ],
      preset: { question: "transfer", chunking: "sections", k: 1, emphasis: "corpus" },
    },
    {
      id: "size",
      title: "Chunk size",
      body: [
        "Chunk size sets how much text one embedding stands for. A small chunk is about one thing, so a question about that thing matches it closely and the prompt gets little else with it. Its cost is context, since the sentence that names the subject or finishes a list may sit in another chunk. A large chunk keeps that context, but one vector has to represent everything in it, so a [[relevant|one-sentence answer]] in a long chunk can rank below [[rank:1|chunks that don't contain it]]. Each large chunk also takes more of the [[budget|token budget]], the most tokens the prompt may use, so fewer of the retrieved chunks fit.",
        "The upper bound is the embedding model's input limit, counted in that model's tokens with any header included. The Sentence Transformers library cuts longer input at the limit, 512 tokens for bge-small-en-v1.5, so the end of an oversized chunk has no effect on its embedding, while OpenAI's embedding API rejects input over 8,192 tokens. A size counted in characters can pass the limit, and LangChain's text splitters count characters by default; their default of 4,000 characters is well over 512 tokens of English text.",
      ],
      preset: { question: "hearing-loop", chunking: "fixed-400", emphasis: "ranking" },
    },
    {
      id: "headers",
      title: "Contextual chunk headers",
      body: [
        "A contextual chunk header is text added in front of a chunk before it is embedded and indexed, most often the [[header|document title and the heading path]], the chain of headings from the top of the document down to the chunk. A section body often leaves its subject to the headings above it, and the header adds that subject back, so a question that names it can find [[relevant|the section]]. The header is part of the text that is embedded and searched; the prompt can take the chunk as written and name the document in the label of its [[sources|numbered source]].",
        "Because the header repeats the title in every chunk of a document, it raises all of them when the title matches the question, and [[topk|the k chunks returned]] can fill with sections of one document that don't answer it. Its tokens count toward the chunk size and the embedding model's input limit. A header repeats the headings, so it adds little to a document whose headings are generic or missing; Anthropic's contextual retrieval covers that case by having a language model write a short context for each chunk from the whole document.",
      ],
      preset: { question: "cloakroom-price", chunking: "sections-headers", emphasis: "ranking" },
    },
    {
      id: "parents",
      title: "Small chunks with a parent section",
      body: [
        "Retrieving small chunks and returning their parent section separates the text that is matched from the text the model reads. Each document is split into small chunks, and each chunk keeps a link to its [[parent|parent]], the section it was cut from. Search runs over the small chunks, where a narrow question finds a close match, and the prompt gets the parent of each retrieved chunk, so an answer split across small chunks of one section arrives whole. Chunks that share a parent bring it into the prompt once. LangChain's parent document retriever works this way, and LlamaIndex's auto-merging retriever swaps retrieved chunks for their parent once enough of the parent's chunks are retrieved.",
        "A parent can be many times larger than the chunk that matched, so each source takes more of the [[budget|token budget]] and carries text the question didn't ask about, and the store keeps the parents as well as the chunks. The parent helps only once a chunk has been found, and a small chunk carries less of its context than a larger one, so a passage that needs its heading or its neighbours to match can rank lower than it would in larger chunks.",
      ],
      preset: { question: "transfer", chunking: "small-parents", parents: true, emphasis: "corpus" },
    },
  ],
  related: [{ label: "RAG cheat sheet", href: "/sheets/retrieval-augmented-generation/" }],
};
