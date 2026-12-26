import type { Cutaway } from "../kit/types";
import type { VectorPreset } from "./preset";

export const cutaway: Cutaway<VectorPreset> = {
  slug: "vector-search",
  title: "Vector search",
  summary: "How an index finds the vectors nearest to a query without comparing it with all of them, and what each kind of index gives up for that.",
  topics: ["databases", "llm"],
  order: 4,
  intro: [
    "Vector search finds the vectors in a collection that are nearest to a query vector. The vectors are usually embeddings, lists of hundreds or thousands of numbers that a model computes from a text, an image or another item, trained so that similar items get vectors close to each other. An index answers the same question while comparing the query vector with only part of the collection, or with smaller copies of the vectors, and in exchange it can miss some of the nearest ones.",
    "The common indexes differ in how they save work. An inverted file (IVF) sorts the vectors into lists and reads only the few lists nearest the query. A graph index such as HNSW walks from vector to vector along links between neighbours. Quantisation replaces each vector with a short code and can be combined with either.",
    "The example uses vectors of two numbers, which can be drawn at their real distances. Some effects are much stronger in the hundreds of dimensions of an embedding.",
  ],
  visual: { label: "Vectors, index and recall" },
  sections: [
    {
      id: "exact-search",
      title: "Exact search",
      body: [
        "Exact search, also called flat or brute-force search, computes the distance from the [[query|query vector]] to every vector in the collection and keeps the k smallest. Its result is the set of [[true|true k nearest neighbours]] by definition. It needs no structure besides the vectors themselves, so an insert or a delete costs nothing extra, and a condition on other data can rule vectors out before they're compared.",
        "The cost of every query grows with the number of vectors times the number of dimensions. The work is plain arithmetic over consecutive memory, which processors do fast, so a collection of a few thousand vectors rarely needs an index. The same goes for a query that first narrows a large collection to a small part, such as one customer's documents. The pgvector extension for PostgreSQL searches exactly until an index is created.",
      ],
      preset: { mode: "exact", a: "euclidean", b: "1200", query: [24, 14] },
    },
    {
      id: "distance-measures",
      title: "Distance measures",
      body: [
        "Three measures are in common use. Euclidean distance is the length of the straight line between two vectors. The dot product multiplies them number by number and adds up the results, and the largest value counts as the nearest. It depends on the angle between the two vectors and on their lengths, so a long vector can rank above a short one that lies closer. Cosine similarity divides the dot product by both lengths, which leaves only the angle.",
        "For vectors of length 1, all three rank neighbours in the same order, because the squared Euclidean distance then equals 2 minus twice the dot product. Many embedding models return vectors of length 1. When lengths differ, the three can return [[returned|different neighbours]], so queries have to use the measure the model was trained for, and an index has to be built for the measure its queries use.",
      ],
      preset: { mode: "exact", a: "cosine", b: "1200", query: [24, 14] },
    },
    {
      id: "many-dimensions",
      title: "Many dimensions",
      body: [
        "With two or three dimensions, an index can give the exact answer and still skip most of the collection. A k-d tree, for example, divides space into boxes and discards every box that lies further from the query than the nearest vectors found so far. That works as long as most vectors are much further away than the nearest ones.",
        "As the number of dimensions grows, the [[distances|distances from a query to all the vectors]] draw together. When the numbers in the vectors are random and independent, the nearest vector ends up almost as far away as the farthest, so hardly any box can be discarded. Beyer et al. (1999) proved this for a broad class of data and measured it with as few as 10 to 15 dimensions, and the documentation of SciPy's k-d tree expects little gain over comparing everything from about 20. Embeddings aren't random. Related items form clusters, which keeps the nearest vectors apart from the rest, and approximate indexes make use of that.",
      ],
      preset: { mode: "exact", a: "euclidean", b: "1200", query: [-40, -34] },
    },
    {
      id: "recall",
      title: "Recall",
      body: [
        "An approximate nearest neighbour (ANN) index compares the query with a small part of the collection and accepts that [[missed|some true neighbours]] aren't in that part. [[recall|Recall]] measures the loss as the share of the true k nearest neighbours that the index returned, averaged over many queries. A missed neighbour leaves no gap in a result, because the index returns [[returned|the next nearest vector]] it did compare, so a loss of recall is invisible unless it's measured. Recall describes only the index. Whether the nearest vectors are relevant depends on the embedding model, which [Hybrid search and reranking](/cutaways/hybrid-search-and-reranking/) covers.",
        "The common indexes have a setting that trades recall for speed and can be changed for each query. To choose it, take a sample of real queries, find their true neighbours with an exact search, then run the same queries through the index at several settings and compare recall and response time. Both depend on the vectors, the queries and k, so results published for other data show which indexes are worth trying, and the setting still has to be measured. The ann-benchmarks project compares libraries this way, plotting recall against queries per second for each dataset.",
      ],
      preset: { mode: "ivf", a: "36", b: "1", query: [0, -13] },
    },
    {
      id: "inverted-lists",
      title: "Inverted lists",
      body: [
        "An inverted file index (IVF) divides the vectors into [[lists|lists]]. When it's built, k-means clustering places a chosen number of centroids so that vectors lie close to one of them, and each vector goes into the list of its nearest centroid. This divides the space into [[cells|cells]], one around each centroid. A search compares the query with all the centroids first, then with the vectors in the [[searched|nearest lists]] only.",
        "The number of lists balances those two steps. With few lists, each one is long. With many, comparing the centroids becomes a cost of its own, and placing them well takes more data. The Faiss wiki suggests 4 to 16 times the square root of the number of vectors for collections under a million, and pgvector suggests one list per thousand rows up to a million rows. Because the centroids are learned, the index should be built once the table holds a representative set of vectors. Centroids placed on an almost empty table don't fit the vectors that arrive later.",
      ],
      preset: { mode: "ivf", a: "64", b: "4", query: [-12, -14] },
    },
    {
      id: "probes",
      title: "Probing more lists",
      body: [
        "The number of lists read for a query is its number of probes. With a single probe, a query near the edge of its cell misses every neighbour on the other side of the edge, however close, because that list is never read. Each further probe reads [[searched|the next nearest list]], which raises recall and adds the distances to all of its vectors.",
        "In two dimensions a cell has only a few cells around it, so a few probes cover every side. With hundreds of dimensions a cell can border on far more of the others and a larger share of the vectors lies close to an edge, so the same recall takes more probes unless the data falls into well-separated clusters. Faiss probes one list by default. So did pgvector until version 1.0, released in December 2026, which changed the default to the square root of the number of lists. Probing every list gives the exact answer, and takes longer than an exact search because of the centroids.",
      ],
      preset: { mode: "ivf", a: "36", b: "4", query: [0, -13] },
    },
    {
      id: "neighbour-graphs",
      title: "Neighbour graphs",
      body: [
        "A graph index [[links|links]] every vector to a few others near it. A search starts at some vector, compares the query with the vectors it links to, moves to the closest of them and repeats, so the [[route|route]] leads towards the query. Moving only while the next vector is closer is called greedy search. It stops at the first vector whose links all lead further away, and that dead end can be far from the true neighbours.",
        "Two things make dead ends rare. One is a search list, which holds the closest vectors found so far, up to a fixed number. The walk continues from the closest vector it hasn't expanded yet, even if that means stepping back, and stops when that vector is further away than everything in a full list. The other is the choice of links. If each vector links only to its very nearest ones, few links lead out of a dense group. HNSW and similar indexes skip a candidate that is closer to an already linked vector than to the vector being linked, which spreads the links over different directions.",
      ],
      snippet: {
        lang: "ts",
        code: `function search(
  start: number,
  size: number,
  distance: (id: number) => number,
  links: (id: number) => number[],
): number[] {
  const nearest = (a: number, b: number) => distance(a) - distance(b);
  const seen = new Set([start]);
  const waiting = [start];
  let list = [start];
  while (waiting.length > 0) {
    const next = waiting.sort(nearest).shift()!;
    const furthest = distance(list.at(-1)!);
    if (list.length === size && distance(next) > furthest) break;
    for (const id of links(next)) {
      if (seen.has(id)) continue;
      seen.add(id);
      waiting.push(id);
      list = [...list, id].sort(nearest).slice(0, size);
    }
  }
  return list;
}`,
      },
      preset: { mode: "graph", a: "nearest4", b: "10", query: [-38, -34] },
    },
    {
      id: "hnsw",
      title: "HNSW",
      body: [
        "HNSW, short for hierarchical navigable small world (Malkov and Yashunin, 2016), stacks several such graphs. The bottom [[layers|layer]] holds every vector, and each layer above holds a random fraction of the one below, so its links cover longer distances. A search starts in the top layer, moves greedily to the vector nearest the query there, and continues from that vector one layer down. A few comparisons in the sparse layers bring it close, and the bottom layer is searched with a search list. The paper reports that search time grows roughly with the logarithm of the number of vectors.",
        "Three settings matter. M is the number of links a new vector gets in each layer, and the bottom layer keeps up to twice as many. The construction list is the search list used while inserting, and a longer one finds better links and makes the build slower. The search list for queries, usually named ef or ef_search, has to hold at least k vectors, and a longer one raises both recall and time. The hnswlib documentation gives 12 to 48 as a range for M that suits most uses, with higher values for high recall in many dimensions. pgvector defaults to an M of 16, a construction list of 64 and a search list of 40.",
      ],
      preset: { mode: "hnsw", a: "6", b: "20", query: [-38, -34] },
    },
    {
      id: "updates",
      title: "Inserts and deletes",
      body: [
        "Inserting into an IVF index is cheap, because the vector only joins the list of its nearest centroid. The centroids stay where the build put them. When the data drifts, for example because documents on a new subject arrive, [[added|the new vectors]] crowd into a few [[lists|lists]] whose centroids were placed for other data. Queries that probe those lists slow down, and the usual remedy is to rebuild the index. SPFresh (2023) avoids full rebuilds by splitting lists that have grown too long and reassigning the vectors around them.",
        "Inserting into HNSW takes a search for the new vector's neighbours and then links it to them. That costs more than appending to a list, but nothing is learned from the data in advance, so an index can start empty and keep growing. Deleting is harder, because routes to other vectors pass through the deleted one. hnswlib only [[deleted|marks it as deleted]]. Searches still walk through it and leave it out of the results, so it keeps costing memory and comparisons until a new vector takes its place. pgvector removes deleted vectors when the table is vacuumed and relinks the ones around them, which can take a while on a large index.",
      ],
      preset: { mode: "updated", a: "ivf", b: "updated", query: [22, -42] },
    },
    {
      id: "quantisation",
      title: "Quantisation",
      body: [
        "Quantisation stores each vector as a shorter [[codes|code]] that stands for a position near it, and computes distances from the codes. It doesn't change how many vectors are compared. It makes each one smaller, so more of the collection fits in memory and a comparison reads less of it. Scalar quantisation stores each 4-byte number in one byte or half a byte. Binary quantisation keeps one bit per number, usually its sign, and compares two codes by counting the bits that differ.",
        "Product quantisation (Jegou, Douze and Schmid, 2011) cuts a vector into parts of several numbers each. For every part, k-means learns a set of typical values, usually 256, and the code stores which of them is closest, one byte per part. The distance to a query is then a sum of values looked up in a small table that is computed once per query. Every kind of code loses detail, so vectors close to each other can get the same code, and their order is lost. Binary codes lose the most and need vectors with hundreds of dimensions, since each dimension contributes a single bit.",
      ],
      preset: { mode: "quantised", a: "product", b: "0", query: [22, -23] },
    },
    {
      id: "rescoring",
      title: "Rescoring with full vectors",
      body: [
        "Codes blur small differences, so the true neighbours are usually near the top of a [[ranking|ranking by codes]] but not in the right order. Rescoring, also called refinement or reranking, takes more candidates from that ranking than the query asked for, reads [[rescored|their full vectors]] and sorts them by the real distance. It recovers every true neighbour among the candidates. A neighbour that the codes ranked below them stays lost.",
        "The coarser the code, the more candidates it takes. In Elasticsearch's disk-based index, 1-bit codes fetch three times as many candidates as requested by default, 2-bit codes one and a half times as many, and codes of 4 bits or more no extra ones. Only the candidates' full vectors are read, so these can stay on disk while the codes are held in memory. DiskANN (2019) is built on that split. It keeps compressed vectors in memory and the graph and the full vectors on a solid-state drive, and its authors searched a billion vectors on one machine with 64 GB of memory.",
      ],
      preset: { mode: "quantised", a: "product", b: "50", query: [22, -23] },
    },
    {
      id: "filters",
      title: "Searching with a filter",
      body: [
        "Many searches carry a condition as well, such as a tenant, a language or a date, and need the nearest vectors among [[matches|those that match]]. Filtering after the search drops the results that don't match. It adds almost nothing to the cost and works when most vectors match, but when few do, it returns fewer than k results or none. Filtering before the search finds the matching vectors first, for example through an ordinary index on the column, and compares all of them exactly. Recall is perfect, and the cost grows with the number of matches.",
        "Filtering during the search walks the graph through vectors that don't match and puts only matching ones in the search list. It can fill the result, but the rarer the matches, the further it walks, until it has [[compared|compared]] more vectors than an exact search over the matches would. Engines combine the three. Elasticsearch filters during the walk and switches to an exact search when few vectors match. pgvector keeps scanning its HNSW index until it has enough matching rows or reaches a limit, by default since version 1.0. For a condition with a few fixed values, a separate index per value avoids the problem.",
      ],
      preset: { mode: "filtered", a: "after", b: "0.1", query: [18, 32] },
    },
    {
      id: "memory",
      title: "Memory and disk",
      body: [
        "A search is fast while the data it reads is in memory. A graph search jumps between vectors stored far apart, so if they have to come from disk, each step waits for a read. An IVF search reads whole lists, which can be stored together, so it depends less on memory.",
        "The full vectors usually take the most space. Their size is the number of vectors times the dimensions times 4 bytes for single-precision numbers. IVF adds a vector id per entry and one centroid per list. HNSW adds its links, which are small next to a vector of a thousand dimensions and about as large as a product code. Ten million vectors of 1,536 dimensions, with product codes of 96 parts and an M of 16, come to these sizes, counting only the links of the bottom layer.",
      ],
      snippet: {
        lang: "text",
        code: `full vectors    10,000,000 x 1,536 x 4 bytes     61.4 GB
1-byte codes    10,000,000 x 1,536 x 1 byte      15.4 GB
1-bit codes     10,000,000 x 1,536 / 8 bytes      1.9 GB
product codes   10,000,000 x 96 bytes             1.0 GB
HNSW links      10,000,000 x 32 x 4 bytes         1.3 GB`,
      },
      preset: { mode: "quantised", a: "scalar4", b: "20", query: [-20, 14] },
    },
    {
      id: "choosing",
      title: "Choosing an index",
      body: [
        "Exact search has nothing to tune and never misses, so measure first whether it's fast enough on the real collection. HNSW usually reaches a given recall with less work than IVF and takes inserts without a rebuild, at the cost of more memory and a slower build. IVF builds faster and adds little to the size of the vectors, which suits a collection that is loaded in bulk and rebuilt on a schedule. Quantisation is a separate decision. It fits either index once the full vectors no longer fit in memory, with rescoring to win back recall.",
        "I'd start with exact search, add HNSW when measured response times call for it, and add quantisation when memory does. A collection too large for one server is split into shards that each have their own index. A query then goes to every shard and the results are merged by distance, unless the shard key is something the query filters on, as described in [Database sharding](/cutaways/database-sharding/).",
      ],
      preset: { mode: "hnsw", a: "6", b: "10", query: [38, -14] },
    },
  ],
  related: [{ label: "RAG cheat sheet", href: "/sheets/retrieval-augmented-generation/" }],
};
