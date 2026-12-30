import assert from 'node:assert/strict';
import { scoreCandidateWithDecision2 } from '../server/services/recruitment-automation.service.js';

// Mock fetch returning a realistic Gemini Decisions API (gemini-decision-2) response
const mockFetch = async (url, init) => {
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
  assert.equal(init.headers['x-goog-api-key'], 'AIzaTestKey123');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'gemini-decision-2');
  assert.ok(body.questions.fit_score);
  assert.ok(body.questions.crit_skills);
  assert.ok(body.questions.has_relevant_experience);

  return new Response(JSON.stringify({
    answers: {
      fit_score: { expected_score: 84, confidence: 0.91 },
      recommendation: { choice: 'Phỏng vấn ngay', confidence: 0.88 },
      education_status: { choice: 'graduated', confidence: 0.95 },
      has_relevant_experience: { probability: 0.92 },
      is_current_student: { probability: 0.05 },
      crit_location: { expected_score: 100 },
      crit_salary: { expected_score: 80 },
      crit_industry: { expected_score: 85 },
      crit_job_title: { expected_score: 90 },
      crit_experience_years: { expected_score: 75 },
      crit_relevant_experience: { expected_score: 88 },
      crit_education: { expected_score: 80 },
      crit_skills: { expected_score: 92 },
    },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const result = await scoreCandidateWithDecision2(
  {},
  { id: 1, name: 'Test Candidate', position: 'AI Engineer' },
  { title: 'AI Engineer' },
  { apiKey: 'AIzaTestKey123', effectivePrompt: 'CV content...', fetchImpl: mockFetch }
);

assert.equal(result.fit_score, 84);
assert.equal(result.recommendation, 'Phỏng vấn ngay');
assert.equal(result.education_status, 'graduated');
assert.equal(result.has_relevant_experience, true);
assert.equal(result.criteria_scores.skills, 92);
assert.equal(result.criteria_scores.location, 100);
assert.match(result.summary, /84\/100/);
assert.match(result.summary, /Phỏng vấn ngay/);

// Vertex Express AQ. key should cleanly return null so caller falls back
const skipped = await scoreCandidateWithDecision2(
  {},
  { id: 2 },
  null,
  { apiKey: 'AQ.VertexKey', effectivePrompt: 'CV', fetchImpl: mockFetch }
);
assert.equal(skipped, null);

console.log('✅ All gemini-decision-2 unit tests PASSED!');
