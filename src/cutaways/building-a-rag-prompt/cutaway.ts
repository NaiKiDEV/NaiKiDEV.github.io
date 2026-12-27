import type { Cutaway } from "../kit/types";
import type { RagPreset } from "../rag/preset";

export const cutaway: Cutaway<RagPreset> = {
  slug: "building-a-rag-prompt",
  title: "Building a prompt from retrieved chunks",
  summary: "How a RAG system fits retrieved chunks into a token budget, orders and merges them, numbers them for citation, and instructs the model to answer from them.",
  topics: ["llm"],
  series: "rag",
  order: 4,
  intro: [
    "Prompt assembly turns the ranked chunks that retrieval returns into the prompt a language model reads, which holds instructions, the chunks as numbered sources, and the question. Assembly decides how many of the retrieved chunks fit a token budget, the order they appear in, whether repeated or adjacent text is combined, how each one is labelled for citation, and what the instructions ask the model to do.",
    "These choices change what the model reads without changing what retrieval found. A passage among the k chunks that retrieval returns can still be left out of the prompt, and one that is included can sit among sources that compete with it or contradict it. Retrieval metrics alone don't show what the model received.",
    "The example corpus is the help centre of a venue that sells tickets, and it holds an older and a newer version of the refund policy.",
  ],
  visual: { label: "Corpus, vector index, ranking and prompt" },
  sections: [
    {
      id: "budget",
      title: "The token budget",
      body: [
        "The [[budget|token budget]] is the number of tokens the prompt may use. It comes from the model's context window, which holds the prompt and the answer together. Room for the longest answer the application allows is set aside first, including any reasoning tokens the model writes before it answers. The parts every prompt carries come off next, the [[instructions|instructions]], the [[question|question]], earlier turns of a conversation and the label of each source, and what remains is for chunks. Token counts depend on the tokenizer, and even models from one provider can count the same text differently, so the budget is counted with the tokenizer of the model that reads the prompt, or with a margin.",
        "Filling the whole window has costs. Input tokens are billed and processed on every question. Accuracy tends to fall as the input grows, an effect Chroma (2025) calls context rot, and its tests found that text resembling the answer without containing it does more harm the longer the input is. Liu et al. (2023) found that answer accuracy levelled off long before retrieval recall did, while Anthropic's contextual retrieval tests found 20 chunks more effective than 10 or 5. The number of chunks worth sending is found by measuring answers on the system's own questions.",
      ],
      preset: { question: "carer", k: 5, budget: 300, emphasis: "prompt" },
    },
    {
      id: "filling",
      title: "Filling the budget",
      body: [
        "Chunks are added in rank order, each with its label, until one doesn't fit. A greedy fill [[left-out|leaves that chunk out]] and tries the ones after it, so a shorter chunk further down the ranking can use room that a longer one above it couldn't. Stopping at the first chunk that doesn't fit keeps the sources in strict rank order but leaves the rest of the budget unused. Cutting the chunk short to make it fit keeps its beginning and can drop the sentence that answers the question.",
        "The budget decides what the model reads after retrieval has finished, so a chunk that holds [[relevant|a relevant passage]] can rank within k and still be left out. [[recall|Recall@k]], the share of a question's relevant passages found in the top k chunks, counts what retrieval returned and reports that passage as found. Measuring which relevant passages reach the prompt as well separates a retrieval miss from a budget miss, and frequent budget misses point to chunks that are long compared with the budget.",
      ],
      preset: { question: "carer", chunking: "fixed-200", k: 3, budget: 300, emphasis: "prompt" },
    },
    {
      id: "order",
      title: "The order of sources",
      body: [
        "Sources can follow the ranking or the documents. In rank order the strongest match comes first and the source numbers follow the ranking. In [[sources|document order]] the sources of each document sit together in the order they appear in it. The steps of a procedure or the parts of a passage split across chunks then read in sequence, and the model can see which passages come from the same document. The cost is that a source's position no longer says how well it matched.",
        "Document order suits answers drawn from a few long documents whose sections depend on each other, such as manuals and contracts, and rank order suits sources from many short, independent documents. A mixed order keeps documents in the order of their best chunk and puts the chunks of each document in reading order. In every order the numbers follow the position in the prompt, so a source's number says where it sits, not how it ranked.",
      ],
      preset: { question: "transfer", k: 5, budget: 600, order: "document", emphasis: "prompt" },
    },
    {
      id: "position",
      title: "Position in a long context",
      body: [
        "Liu et al. gave models a question with 10, 20 or 30 documents, one of which held the answer, and moved that document from the first position to the last. Accuracy was highest with the answer at the start or the end of the context and lowest in the middle, and in the longer settings one model scored worse in the worst position than with no documents at all. Ordering [[sources|best at the ends]] follows from that result. It puts the best chunk first, the second best last and the weakest in the middle. The paper itself suggested ranking relevant documents toward the start or retrieving fewer.",
        "Later work disagrees on how far the effect generalises. Veseli et al. (2025) found it strongest when the input fills up to half of the model's context window, and with fuller windows the advantage of the start faded while information near the end stayed easiest to use. Chroma's tests of recent models found no notable difference between positions in a simple lookup task, although accuracy still fell as the input grew. For prompts of 20,000 tokens and more, Anthropic's guide places the documents before the instructions and the [[question|question]], and reports that a question at the end improved response quality by up to 30 percent in its tests.",
      ],
      preset: { question: "carer", k: 5, budget: 600, order: "edges", emphasis: "prompt" },
    },
    {
      id: "overlap",
      title: "Overlapping text",
      body: [
        "Chunks cut with [[overlap|overlap]] repeat the end of each chunk at the start of the next, so a passage shorter than the overlap that crosses a boundary is whole in the following chunk. When neighbouring chunks are both retrieved, the prompt carries the repeated text twice. That spends budget on text the prompt already holds and puts the same sentences under two source numbers.",
        "Removing from each [[sources|source]] the text that an earlier source of the same document already holds keeps every sentence once. Comparing positions in the document makes the check exact and cheap, but it only finds repeats within one document. The same paragraph copied into two documents shares no position and needs a comparison of the text itself, for example a hash of each normalised paragraph. A trimmed source can start mid-sentence, and the two parts of the passage still sit under separate numbers.",
      ],
      preset: { question: "transfer", chunking: "fixed-200-overlap", k: 3, dedupe: true, emphasis: "prompt" },
    },
    {
      id: "neighbours",
      title: "Merging neighbouring chunks",
      body: [
        "Chunks of the same document that overlap or touch can be merged into one [[sources|source]], their text joined in document order under one label and one number. A passage that chunking cut in two is whole again, a citation of it points to one place, and the prompt saves the second label and any overlap.",
        "Merging makes citations coarser, because one number now covers a longer passage that a reader has to search for the claim. In rank order the merged source takes the position of its best chunk, which moves the weaker neighbour forward with it. Some systems go further and add the chunks on either side of every retrieved chunk, or the text between two retrieved chunks of a document, which restores context at the cost of tokens that retrieval never ranked.",
      ],
      preset: { question: "transfer", chunking: "fixed-200", k: 3, merge: true, emphasis: "prompt" },
    },
    {
      id: "citations",
      title: "Numbered sources and citations",
      body: [
        "Each [[sources|source]] gets a number in the order it appears in the prompt and a label, usually its document title, and the instructions ask for citations by number. The numbers mean something only within one prompt, so the application stores the map from each number to its document and span with the answer. The map turns each citation into a link to the passage. Numbers are short and easy to validate, while document ids or URLs used as labels cost more tokens and resolve only when they are copied exactly.",
        "Part of a citation can be checked mechanically. A number that matches no source, or a sentence with no number, can be found in the text. Whether the cited source supports the sentence needs a reviewer or a second model, and it is the property evaluations measure as faithfulness. Asking for word-for-word quotes lets the application look each quote up in the source text. Some model APIs take the sources as separate documents and return each citation as a pointer into them that the API guarantees is valid, which a number written into the answer isn't.",
      ],
      preset: { question: "carer", k: 5, budget: 600, merge: true, emphasis: "prompt" },
    },
    {
      id: "grounded",
      title: "Answering only from the sources",
      body: [
        "[[instructions|Grounding instructions]] ask the model to answer only from the sources, to cite each source it uses, and to say so when the sources don't contain the answer. Answering only from the sources makes every claim checkable against the prompt, since anything the model adds from its training data has no source to point to. Permission to say that the sources don't contain the answer gives the model a correct response to a question the corpus can't answer.",
        "An instruction is a request the model was trained to follow, not a constraint the system enforces. Grounding is therefore checked on the output, with citations that resolve, quotes that match their source and faithfulness evaluations on a test set. Answering only from the sources also rules out general knowledge that would help, such as explaining a term the sources use without defining it. Some systems allow that knowledge and ask the model to mark the statements that don't come from the sources.",
      ],
      preset: { question: "wifi", k: 3, budget: 300, emphasis: "prompt" },
    },
    {
      id: "conflicts",
      title: "Conflicting and outdated sources",
      body: [
        "Retrieval ranks by similarity to the question, and an outdated version of a document matches about as well as the current one, because both are about the same thing. When both reach the prompt the sources disagree, and the retrieved chunks may not say which one applies. [[sources|Dates on the source labels]] and an [[instructions|instruction]] to follow the most recently updated source and to say that the sources disagree give the model a rule for choosing and ask it to point out the conflict.",
        "The dates cost a few tokens per source, and a date is only as reliable as the metadata behind it. An updated date also changes when a typo is corrected, and a policy can be published before it takes effect, so an effective date is the better field where documents have one. The other option keeps outdated versions out of the prompt. The indexing pipeline removes or flags a document when a newer version replaces it, or the search filters on a status stored with each chunk. That requires knowing which document replaces which, and it loses the history needed for questions about what applied at an earlier date.",
      ],
      preset: { question: "refund-deadline", k: 3, budget: 600, dates: true, instructions: "dated", emphasis: "prompt" },
    },
  ],
  related: [{ label: "RAG cheat sheet", href: "/sheets/retrieval-augmented-generation/" }],
};
