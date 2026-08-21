/**
 * Lightweight RAG (retrieval-augmented generation) for grounding the
 * LLM-based evaluation and hint prompts with curated clinical guidance.
 *
 * Deliberately dependency-free (no vector DB, no embeddings API call --
 * that would be an unnecessary network dependency and cost for ~24
 * short knowledge-base entries). Uses TF-IDF-weighted cosine similarity
 * over a bag-of-words representation, which is more than adequate at
 * this corpus size and keeps this synchronous and free to run.
 */

const fs = require("fs");
const path = require("path");

const KB_PATH = path.join(__dirname, "..", "data", "knowledge-base.json");

let knowledgeBase = [];
let corpusReady = false;
let idf = new Map();
let docVectors = [];

function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2);
}

function termFrequencies(tokens) {
  const freq = new Map();
  for (const token of tokens) {
    freq.set(token, (freq.get(token) || 0) + 1);
  }
  return freq;
}

function buildCorpus() {
  if (corpusReady) return;

  try {
    knowledgeBase = JSON.parse(fs.readFileSync(KB_PATH, "utf8"));
  } catch (error) {
    console.error("[RAG] Failed to load knowledge base:", error.message);
    knowledgeBase = [];
    corpusReady = true;
    return;
  }

  const docFreq = new Map();
  const docs = knowledgeBase.map((entry) => {
    const text = [entry.topic, (entry.tags || []).join(" "), entry.text].join(" ");
    const tokens = tokenize(text);
    const tf = termFrequencies(tokens);
    for (const term of tf.keys()) {
      docFreq.set(term, (docFreq.get(term) || 0) + 1);
    }
    return { tf, length: tokens.length };
  });

  const numDocs = knowledgeBase.length || 1;
  for (const [term, count] of docFreq.entries()) {
    idf.set(term, Math.log((numDocs + 1) / (count + 1)) + 1);
  }

  docVectors = docs.map(({ tf }) => {
    const vector = new Map();
    for (const [term, count] of tf.entries()) {
      vector.set(term, count * (idf.get(term) || 1));
    }
    return vector;
  });

  corpusReady = true;
}

function vectorNorm(vector) {
  let sumSquares = 0;
  for (const weight of vector.values()) {
    sumSquares += weight * weight;
  }
  return Math.sqrt(sumSquares) || 1;
}

function cosineSimilarity(vectorA, vectorB) {
  let dot = 0;
  const [smaller, larger] = vectorA.size < vectorB.size ? [vectorA, vectorB] : [vectorB, vectorA];
  for (const [term, weight] of smaller.entries()) {
    const otherWeight = larger.get(term);
    if (otherWeight) dot += weight * otherWeight;
  }
  return dot / (vectorNorm(vectorA) * vectorNorm(vectorB));
}

/**
 * Retrieve the top-K most relevant knowledge-base entries for a free-text
 * query (e.g. a case's complaint + expected diagnosis + differentials).
 * Returns [] gracefully if nothing scores above a minimal relevance floor,
 * so callers can simply omit the RAG section from their prompt rather
 * than injecting noise.
 */
function retrieveGuidance(query, topK = 3, minScore = 0.05) {
  buildCorpus();
  if (!knowledgeBase.length) return [];

  const queryTokens = tokenize(query);
  if (!queryTokens.length) return [];

  const queryTf = termFrequencies(queryTokens);
  const queryVector = new Map();
  for (const [term, count] of queryTf.entries()) {
    queryVector.set(term, count * (idf.get(term) || 1));
  }

  const scored = knowledgeBase.map((entry, index) => ({
    entry,
    score: cosineSimilarity(queryVector, docVectors[index])
  }));

  return scored
    .filter((item) => item.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((item) => ({
      id: item.entry.id,
      topic: item.entry.topic,
      text: item.entry.text,
      relevance: Math.round(item.score * 1000) / 1000
    }));
}

/** Build a short "Reference clinical guidance" block to inject into a prompt. */
function buildGuidanceBlock(query, topK = 3) {
  const results = retrieveGuidance(query, topK);
  if (!results.length) return "";

  const lines = results.map((r) => `- ${r.topic}: ${r.text}`);
  return [
    "Reference clinical guidance (retrieved from a curated knowledge base -- use to check accuracy, do not quote verbatim):",
    ...lines
  ].join("\n");
}

module.exports = {
  retrieveGuidance,
  buildGuidanceBlock
};
