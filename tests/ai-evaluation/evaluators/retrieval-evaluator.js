/**
 * Retrieval Evaluator - Computes Recall@K, Precision@K, HitRate@K, MRR@K, nDCG@K, and Section Match
 */

export function evaluateRetrieval(retrievedDocIds = [], expectedDocIds = [], options = {}) {
  if (!expectedDocIds || expectedDocIds.length === 0) {
    return {
      recallAt5: 1.0,
      recallAt10: 1.0,
      precisionAt3: 1.0,
      precisionAt5: 1.0,
      hitRateAt5: 1.0,
      mrrAt10: 1.0,
      ndcgAt10: 1.0,
      sectionMatchRate: 1.0,
    };
  }

  const expectedSet = new Set(expectedDocIds);

  // Deduplicate retrieved doc IDs per position to calculate document-level metrics
  const dedupe = (arr) => {
    const out = [];
    const seen = new Set();
    for (const id of arr) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  const uniqueTop3 = dedupe(retrievedDocIds.slice(0, 3));
  const uniqueTop5 = dedupe(retrievedDocIds.slice(0, 5));
  const uniqueTop10 = dedupe(retrievedDocIds.slice(0, 10));

  const hits3 = uniqueTop3.filter(id => expectedSet.has(id)).length;
  const hits5 = uniqueTop5.filter(id => expectedSet.has(id)).length;
  const hits10 = uniqueTop10.filter(id => expectedSet.has(id)).length;

  const recallAt5 = Math.min(1.0, hits5 / expectedDocIds.length);
  const recallAt10 = Math.min(1.0, hits10 / expectedDocIds.length);
  const precisionAt3 = uniqueTop3.length > 0 ? hits3 / uniqueTop3.length : 0;
  const precisionAt5 = uniqueTop5.length > 0 ? hits5 / uniqueTop5.length : 0;
  const hitRateAt5 = hits5 > 0 ? 1.0 : 0.0;

  // MRR@10 (Mean Reciprocal Rank) of first unique relevant document
  let mrrAt10 = 0;
  for (let rank = 0; rank < uniqueTop10.length; rank++) {
    if (expectedSet.has(uniqueTop10[rank])) {
      mrrAt10 = 1.0 / (rank + 1);
      break;
    }
  }

  // nDCG@10 (Normalized Discounted Cumulative Gain)
  let dcg = 0;
  for (let rank = 0; rank < uniqueTop10.length; rank++) {
    const isRel = expectedSet.has(uniqueTop10[rank]) ? 1 : 0;
    if (isRel) {
      dcg += 1.0 / Math.log2(rank + 2);
    }
  }

  let idcg = 0;
  const idealHits = Math.min(expectedDocIds.length, 10);
  for (let rank = 0; rank < idealHits; rank++) {
    idcg += 1.0 / Math.log2(rank + 2);
  }

  const ndcgAt10 = idcg > 0 ? (dcg / idcg) : 0;

  // Optional Section-Level Match (checks whether retrieved section titles contain expected section keywords)
  let sectionMatchRate = 1.0;
  const expectedSections = Array.isArray(options?.expectedSections) ? options.expectedSections.filter(Boolean) : [];
  const retrievedSections = Array.isArray(options?.retrievedSections) ? options.retrievedSections.filter(Boolean) : [];
  if (expectedSections.length > 0) {
    const lowerRet = retrievedSections.map(s => String(s).toLowerCase());
    const matchedSecs = expectedSections.filter(exp =>
      lowerRet.some(r => r.includes(String(exp).toLowerCase()))
    ).length;
    sectionMatchRate = matchedSecs / expectedSections.length;
  }

  return {
    recallAt5: Number(recallAt5.toFixed(4)),
    recallAt10: Number(recallAt10.toFixed(4)),
    precisionAt3: Number(precisionAt3.toFixed(4)),
    precisionAt5: Number(precisionAt5.toFixed(4)),
    hitRateAt5: Number(hitRateAt5.toFixed(4)),
    mrrAt10: Number(mrrAt10.toFixed(4)),
    ndcgAt10: Number(ndcgAt10.toFixed(4)),
    sectionMatchRate: Number(sectionMatchRate.toFixed(4)),
  };
}
