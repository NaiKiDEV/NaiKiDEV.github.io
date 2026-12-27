import type { Cutaway } from "../kit/types";
import type { RagPreset } from "../rag/preset";

export const cutaway: Cutaway<RagPreset> = {
  slug: "retrieval-augmented-generation",
  title: "Retrieval augmented generation",
  summary: "How retrieval augmented generation finds passages for a question and puts them into a prompt, where retrieval fails, and how it is measured.",
  topics: ["llm"],
  series: "rag",
  order: 1,
  intro: [
    "Retrieval augmented generation (RAG) answers a question with a language model that is given passages retrieved for that question from a collection of documents, the corpus. A model knows only what was in its training data, which leaves out private documents and anything written after training. Retrieval puts that text into the prompt when the question is asked, and the answer can cite the passage each claim came from.",
    "The name comes from Lewis et al. (2020), who paired a dense retriever over Wikipedia passages with a sequence-to-sequence generator; it now covers any system that retrieves text and adds it to a model's prompt. The alternatives differ in where the knowledge lives. Training the documents into the model makes it slow to update and leaves answers without sources. Putting the whole corpus into every prompt works only while the corpus fits the context window, and every question pays for reading all of it.",
    "The example corpus is the help centre of a venue that sells tickets, with articles on refunds, seating, accessibility, payments and getting there.",
  ],
  visual: { label: "Corpus, vector index, ranking and prompt" },
  sections: [
    {
      id: "pipelines",
      title: "The indexing and query pipelines",
      body: [
        "A RAG system runs two pipelines. The [[corpus|indexing pipeline]] runs when documents change. It splits each document into chunks, passages short enough to be retrieved on their own. An embedding model turns each chunk into a vector, a list of numbers that represents its meaning, and the vectors go into a vector index, a store that is searched by similarity. The [[query|query pipeline]] runs once per question. It embeds the question with the same model, searches the index for the closest chunks, selects the ones that fit, and builds the [[prompt|prompt]] the language model reads.",
        "The split keeps the expensive work off the request path. The corpus needs one embedding per chunk, computed once per change, while a question costs one embedding and a search. The cost is that the index is a copy of the documents, so an edited document is answered from its old text until it is indexed again.",
      ],
      preset: { question: "doors", emphasis: "path" },
    },
    {
      id: "chunks",
      title: "Chunks",
      body: [
        "A [[chunk|chunk]] is a passage cut from a document, and it is the unit that is embedded, indexed and retrieved. Documents are split because a whole document is often longer than the embedding model accepts, because one vector for a long document blurs all of its topics together, and because the prompt has room for a few passages rather than every document that touches the question.",
        "Chunk size is counted in tokens, the units a model reads, and the same text gives different counts with different tokenizers. Small chunks match a question closely but can cut an answer in two or separate a passage from the heading that explains it. Large chunks keep more context but weaken the match and use more of the prompt. Splitting at [[boundary|headings and paragraphs]], with a maximum size for long sections, keeps most chunks on a single topic.",
      ],
      preset: { question: "doors", emphasis: "corpus" },
    },
    {
      id: "embeddings",
      title: "Embeddings and similarity",
      body: [
        "An [[index|embedding]] is a fixed-length vector that an embedding model produces for a text. The model is trained so that texts with related meaning get vectors that point in similar directions, and the question is embedded with the same model to give the [[query|query vector]]. [[similarity|Similarity]] is usually the cosine of the angle between two embeddings; for vectors normalised to length 1 it equals their dot product, which is cheaper to compute.",
        "Because the comparison is on meaning, a question can find a chunk that shares none of its words. Some models are trained with an instruction in front of each question and none in front of passages, and leaving it out costs some retrieval quality without raising an error. Embeddings have hundreds of dimensions, so a two-dimensional picture of them keeps some distances and distorts others, and nearness is always measured in the full space.",
      ],
      preset: { question: "doors", emphasis: "index" },
    },
    {
      id: "top-k",
      title: "Top-k retrieval",
      body: [
        "The search returns the [[topk|k chunks]] most similar to the query vector, called the top-k. The choice of k is a trade. A small k keeps the prompt short and the sources on topic, while a large k makes it more likely that the passage with the answer is included but gives the model more unrelated text to read past. The search returns k chunks whether or not any of them answers the question.",
        "An exact search compares the query vector with every chunk embedding, which stays fast up to many thousands of chunks. Large indexes use approximate nearest neighbour structures such as HNSW (Malkov and Yashunin), which visit a small part of the index per query and can miss a true neighbour in exchange for speed.",
      ],
      preset: { question: "carer", emphasis: "ranking" },
    },
    {
      id: "prompt",
      title: "A prompt with numbered sources",
      body: [
        "The selected chunks go into the [[prompt|prompt]] with the [[instructions|instructions]] and the [[question|question]]. Each chunk becomes a numbered [[sources|source]], usually with its document title, so the answer can cite the number and a reader can check each claim against the passage behind it. The instructions usually ask for an answer from the sources only, and for a plain statement when they don't contain one, because a model left to itself fills gaps from its training data without saying which parts came from where.",
        "Everything in the prompt counts against the model's context window, the amount of text it can read at once, and is paid for on every question, so the prompt has a [[budget|token budget]]. Chunks are added in rank order, and a chunk that doesn't fit is [[left-out|left out]]. More sources make it more likely that the answer is present but don't make the model use it. Liu et al. found that several models used information at the start and end of a long context better than information in the middle.",
      ],
      preset: { question: "carer", budget: 300, emphasis: "prompt" },
    },
    {
      id: "missed-passages",
      title: "Missed passages",
      body: [
        "Retrieval misses when [[relevant|the chunk with the answer]] ranks below k. Nothing later in the pipeline can recover it. The model can't cite a passage it never received, and with instructions to stay within the sources the best it can do is say that it doesn't know.",
        "Vector search misses in recognisable ways. An embedding captures what a text is about more than its exact characters, so identifiers that look alike, such as error codes or ticket classes, get similar vectors, and a question about one code matches passages about codes in general. Keyword search ranks chunks by the words they share with the question, weighting rare words higher, so it finds exact identifiers but misses passages that say the same thing in other words. Running both and fusing the two rankings, then reordering the best candidates with a reranker that reads the question and each chunk together, is the usual remedy.",
      ],
      preset: { question: "class-code", emphasis: "ranking" },
    },
    {
      id: "unanswerable",
      title: "Questions the corpus can't answer",
      body: [
        "When no document holds the answer, the search still returns the k chunks closest in topic. [[similarity|Similarity scores]] don't settle whether any of them answers the question. Their scale depends on the model, and the best match for a question the corpus can't answer can score as high as the best match for one it can, so a fixed cut-off either drops real answers or lets unrelated chunks through. Reranker scores have the same limit, because a cross-encoder outputs a raw score on a scale set by its training, not the probability that a chunk is relevant.",
        "The decision falls to the model, which has to notice that none of the sources answers the question. [[instructions|Instructions]] that ask for an answer from the sources only, and for a plain statement when they don't contain one, make that an expected outcome instead of a failure.",
      ],
      preset: { question: "wifi", emphasis: "ranking" },
    },
    {
      id: "lost-context",
      title: "Chunks without their context",
      body: [
        "A chunk is embedded on its own, so it carries only the context written inside it. A section under a heading such as prices, in a document whose title names what is being priced, becomes a chunk that states a price for nothing in particular. Its embedding matches questions about prices in general, and a question that names the thing ranks the chunks that mention the name above [[relevant|the one with the price]].",
        "A cheap fix adds [[header|the document title and the heading path]] to each chunk before it is embedded and indexed, called a contextual chunk header. It costs a few tokens per chunk and relies on documents having titles and headings worth repeating. Anthropic's contextual retrieval goes further and has a language model write a short context for each chunk from the whole document, at the cost of one model call per chunk at indexing time.",
      ],
      preset: { question: "cloakroom-price", emphasis: "corpus" },
    },
    {
      id: "measuring",
      title: "Measuring retrieval",
      body: [
        "Retrieval can be measured apart from the answer, which matters because a wrong answer has two possible causes: the passage never reached the prompt, or the model misread it. The measurement needs a set of questions, each labelled with the passages that answer it. Labels are best kept as character spans in the source documents rather than chunk ids, so that the same labels still hold after the chunking changes.",
        "[[recall|Recall@k]] is the share of a question's relevant passages that the top k chunks contain, and its average over the set says how often the model receives what it needs. The [[first-relevant|rank of the first relevant chunk]] shows how far a miss fell below the cut-off, and its reciprocal averaged over the set, the mean reciprocal rank, rewards systems that rank the answer near the top. Answer quality is judged separately, for example by checking that each claim in the answer follows from the sources the model was given.",
      ],
      preset: { question: "money-back", k: 3, emphasis: "path" },
    },
  ],
  related: [{ label: "RAG cheat sheet", href: "/sheets/retrieval-augmented-generation/" }],
};
