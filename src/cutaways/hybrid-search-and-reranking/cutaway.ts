import type { Cutaway } from "../kit/types";
import type { RagPreset } from "../rag/preset";

export const cutaway: Cutaway<RagPreset> = {
  slug: "hybrid-search-and-reranking",
  title: "Hybrid search and reranking",
  summary: "How vector search and BM25 keyword search are fused into one ranking, how a cross-encoder reranks the best candidates, and where each step can lose a passage.",
  topics: ["llm"],
  series: "rag",
  order: 3,
  intro: [
    "Hybrid search ranks the chunks of a corpus, the passages its documents are split into, with two methods and fuses the two rankings into one. Vector search, also called dense retrieval, ranks chunks by the similarity of their embeddings, vectors that a model computes from text, to the embedding of the question. Keyword search, also called lexical retrieval, ranks them by the words they share with the question, weighted by how rare each word is. Reranking adds a second stage over the first chunks of the ranking, called the candidates. A cross-encoder, a slower model that reads the question and a chunk together, scores each candidate, and the top k of its order are kept. In [retrieval augmented generation](/cutaways/retrieval-augmented-generation/), those chunks become the sources in the prompt.",
    "The two methods compare different things, so they fail on different questions. Vector search matches meaning and finds a passage that shares no words with the question, but it can rank the chunk with an exact identifier below chunks that only resemble it; keyword search finds an exact identifier and misses a passage that says the same thing in other words. The reranker is more accurate than either and too slow to run over a whole corpus, so it reorders only what the first stage fetched.",
    "The example corpus is the help centre of a venue that sells tickets, whose articles mix plain explanations with codes for ticket classes and payment errors.",
  ],
  visual: { label: "Corpus, vector index, ranking and prompt" },
  sections: [
    {
      id: "vector-misses",
      title: "What vector search misses",
      body: [
        "[[list:vector|Vector search]] compares one embedding per chunk with the [[query|query vector]], the question's embedding, and an embedding represents what the whole chunk is about in a few hundred numbers. Chunks that share their wording and differ only in an identifier, such as a code or a product name, get similar embeddings. A question about one code then matches every chunk of that kind about equally, and [[relevant|the chunk with the exact code]] can land anywhere among them, sometimes below k.",
        "Rare terms make this worse, because an embedding model knows a term only as well as its training data covered it, and a subword tokenizer splits an unfamiliar code or name into common pieces, none of which identifies it. Sciavolino et al. (2021) found dense retrievers far worse than keyword search on simple questions about entities, generalising only to entities common in their training data. The BEIR benchmark (Thakur et al., 2021) found keyword search ahead of several dense models on many corpora unlike the ones they were trained on. Neither result means every identifier is missed, and whether the exact one makes the top k varies from question to question.",
      ],
      preset: { question: "class-code", search: "vector", pair: ["keyword", "vector"], emphasis: "ranking" },
    },
    {
      id: "bm25",
      title: "Keyword search with BM25",
      body: [
        "[[list:keyword|Keyword search]] scores a chunk by the terms it shares with the question, and BM25 is the standard scoring function for it and the default in Elasticsearch. Each shared term adds a weight times a term frequency part. The weight, inverse document frequency, is high for a term that few chunks contain, so a rare code counts for far more than a common word. The term frequency part saturates, so each further occurrence adds less than the one before, and k1 sets how quickly. It is also normalised by the chunk's length relative to the average, so a long chunk doesn't score higher only because it contains more words, and b sets how strongly, from 0 for no length normalisation to 1 for full.",
        "Lucene and Elasticsearch default to k1 = 1.2 and b = 0.75. Robertson and Zaragoza's review of BM25 gives ranges instead of one setting, with b between 0.5 and 0.8 and k1 between 1.2 and 2 working reasonably well in many collections. Lucene adds 1 inside the logarithm of the weight, so a term found in more than half the chunks still counts a little instead of lowering the score.",
      ],
      snippet: {
        lang: "text",
        code: `score = sum over question terms t found in the chunk of
  idf(t) * f * (k1 + 1) / (f + k1 * (1 - b + b * len / avglen))

idf(t) = ln(1 + (N - n + 0.5) / (n + 0.5))

f       times t occurs in the chunk
len     terms in the chunk; avglen, the average over all chunks
N       chunks in the index; n, the chunks that contain t
k1 1.2, b 0.75`,
      },
      preset: { question: "class-code", search: "keyword", pair: ["keyword", "vector"], emphasis: "ranking" },
    },
    {
      id: "keyword-misses",
      title: "What keyword search misses",
      body: [
        "[[list:keyword|Keyword search]] finds only the terms a chunk shares with the question, after an analyser has split the text, lowercased it and, depending on its settings, reduced words to a stem or dropped common words. When the question names the same thing in different words from the passage, which is called vocabulary mismatch, [[relevant|the chunk with the answer]] gets nothing for those words, while the words the question shares with unrelated chunks still score. Unless the analyser drops them, common words count as well, at a low weight, and a chunk that happens to contain several of them can outrank the answer.",
        "Stemming lets a plural match its singular but does nothing for a different word. A synonym list maps a phrase to the term the corpus uses, but it covers only the phrases someone wrote into it and has to be maintained by hand. [[list:vector|Vector search]] bridges vocabulary mismatch without either, because it compares the question and the chunk by meaning, and that is the reason to run both methods and combine their rankings.",
      ],
      preset: { question: "money-back", search: "keyword", pair: ["keyword", "vector"], emphasis: "ranking" },
    },
    {
      id: "fusion",
      title: "Reciprocal rank fusion",
      body: [
        "Hybrid search has to merge two rankings whose scores aren't comparable. A BM25 score has no fixed range, since it grows with the number and rarity of the question's terms and depends on the corpus, while cosine similarity from some embedding models stays within a narrow band, so adding the two would let whichever spreads wider decide. [[list:fused|Reciprocal rank fusion]] (RRF), from Cormack, Clarke and Buettcher (2009), ignores the scores. Each list gives a chunk 1 / (k + rank), with ranks counted from 1, and the chunks are sorted by the sum.",
        "The paper fixed k = 60 in a pilot run and found the choice not critical, and Elasticsearch and OpenSearch default to 60. A k that large flattens the differences between ranks. First place in one list is worth 1/61 and tenth place in both lists 2/70, so a chunk that both methods rank fairly high comes ahead of one that a single method puts first. Engines also take a weight per list, and some offer score fusion instead, which rescales each list's scores to a common range and adds them with weights. Score fusion keeps how far apart the scores were, but the weights have to be chosen, and min-max scaling gives the best chunk of each list full marks even when none is relevant.",
      ],
      preset: { question: "class-code", search: "hybrid", pair: ["vector", "fused"], emphasis: "ranking" },
    },
    {
      id: "fusion-cost",
      title: "What fusion costs",
      body: [
        "Because RRF favours chunks that both lists contain, a passage that only one method finds is at a disadvantage. Each list contributes only its candidates, a fixed number of its best chunks, so a passage that the other method doesn't return at all gets one term, while chunks that both lists hold, even in the middle of each, get two and can pass it. A passage that the weaker method still returns, however low, gets its second term and usually rises.",
        "The loss shows on questions where one method fails outright. Under vocabulary mismatch, the keyword list is made of chunks that share incidental words with the question, and those that vector search also returns move past [[relevant|the answer]], which can end up below k after fusion although vector search alone ranked it within the top k. Whether fusion helps on more questions than it hurts shows in [[recall|recall@k]], the share of a question's relevant passages found in the top k, measured for each method alone and for the fused list on the same labelled questions. A weight per list, more candidates per list or a reranker after fusion reduces the loss, and only the reranker reads the text of the chunks.",
      ],
      preset: { question: "money-back", search: "hybrid", pair: ["vector", "fused"], emphasis: "ranking" },
    },
    {
      id: "reranking",
      title: "Reranking with a cross-encoder",
      body: [
        "The embedding model behind vector search is a bi-encoder, which encodes the question and each chunk separately, so chunk embeddings are computed once at indexing time and a search costs one encoding and a comparison per chunk. A cross-encoder takes the question and one chunk as a single input, so every layer can relate words of the question to words of the chunk, and its scores are more accurate. Nothing can be computed ahead of time, and every chunk it scores costs a full model pass at question time. Reimers and Gurevych (2019) put finding the most similar pair among 10,000 sentences at about 65 hours with a BERT cross-encoder, against about 5 seconds with sentence embeddings.",
        "A cross-encoder therefore runs as a second stage that scores only the candidates a cheaper first stage fetched. Because the [[list:reranked|reranker]] scores every candidate itself, it can lift a passage that fusion pushed down, as long as the passage is still among the candidates. Late-interaction models such as ColBERT (Khattab and Zaharia, 2020) sit between the two designs, storing a set of token vectors for each chunk ahead of time and scoring a chunk by matching each token vector of the question to its closest one in the chunk. In the BEIR benchmark, reranking and late-interaction models were the most accurate on average and also the most expensive to run.",
      ],
      preset: { question: "money-back", search: "hybrid", rerank: true, pair: ["fused", "reranked"], emphasis: "ranking" },
    },
    {
      id: "approximate-search",
      title: "Approximate nearest neighbour indexes",
      body: [
        "Exact vector search compares the [[query|query vector]] with every embedding in the [[index|vector index]], so its cost grows with the corpus. An approximate nearest neighbour (ANN) index examines a small part of the vectors per question and can miss some of the true [[topk|top k]]. HNSW (Malkov and Yashunin) links each vector to a few near neighbours in a graph of several layers, sparser towards the top, and a search moves greedily towards the query vector from the top layer down. More links per vector and a longer search list, the closest vectors found so far, raise recall at the cost of memory and time. In hnswlib the search list must be at least as long as the number of results requested, so fetching more candidates also makes each search slower.",
        "Other index types partition or compress the vectors. An inverted file (IVF) index clusters them with k-means and searches only the clusters nearest the query vector. Product quantisation (PQ) splits each vector into parts and stores a short code for each part, which saves memory and makes distances approximate. Relevance labels can't tell an ANN miss from a ranking miss, so the index is measured on its own, as the share of the exact search's top k that it returns. [Vector search](/cutaways/vector-search/) covers these indexes in depth.",
      ],
      preset: { question: "transfer", search: "vector", pair: ["keyword", "vector"], emphasis: "index" },
    },
    {
      id: "candidates",
      title: "How many candidates to fetch and keep",
      body: [
        "A two-stage search fetches a number of candidates and keeps k of them after reranking. The [[list:reranked|reranker]] can only reorder what it receives, so a passage that the first stage ranks below the candidate cut is lost however the reranker would have scored it, and the first stage's recall at the candidate count is the ceiling for everything after it. With hybrid search the cut also applies to each list before fusion. Every extra candidate costs one more cross-encoder pass on every question, so reranking time grows with the count.",
        "Published setups vary widely. Nogueira and Cho's early BERT reranker (2019) reordered the first 1,000 BM25 results, the sentence-transformers documentation reranks 100, and Anthropic's contextual retrieval experiments reranked 150 and kept 20, finding 20 more effective than 10 or 5. Liu et al. found that model accuracy stopped improving long before retrieval recall did, which favours keeping fewer. Both numbers depend on the reranker's speed, the room in the prompt and the questions, so they are set by measuring the first stage's recall at several candidate counts, then [[recall|recall@k]] after reranking for a few values of k.",
      ],
      preset: { question: "class-code", search: "vector", rerank: true, candidates: 5, pair: ["vector", "reranked"], emphasis: "ranking" },
    },
  ],
  related: [{ label: "RAG cheat sheet", href: "/sheets/retrieval-augmented-generation/" }],
};
