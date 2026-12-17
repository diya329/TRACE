import { GoogleGenAI } from '@google/genai';
import type { ClassificationResult } from '../src/types/trace.ts';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function generateForensicExplanation(params: {
  testId: string;
  kitManufacturer: string;
  testType: string;
  classification: ClassificationResult;
}): Promise<{ explanation: string; model: string }> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }

  const { testId, kitManufacturer, testType, classification } = params;
  const cal = classification.calibrationReport;
  const qual = classification.qualityReport;

  const prompt = [
    `Test ID: ${testId}`,
    `Kit: ${kitManufacturer} — ${testType}`,
    `Configured Interpretation Profile: ${classification.profileName} (${classification.profileVersion}, demo=${classification.isDemoProfile})`,
    `Deterministic Presumptive Category (FIXED — DO NOT ALTER): ${classification.category}`,
    `Confidence Score: ${classification.confidence}%`,
    `Observed Calibrated Colour: ${classification.observedColorDescription} (${cal.calibratedReactionHex})`,
    `White-Balance Gains: R=${cal.whiteBalanceGains.r}, G=${cal.whiteBalanceGains.g}, B=${cal.whiteBalanceGains.b}; Est. Illuminant=${cal.lightingEstimateKelvin}K`,
    `Reference Card Calibration Error: ΔE2000 before=${cal.meanDeltaEBefore}, after=${cal.meanDeltaEAfter}`,
    `Nearest Positive Band: ${classification.nearestPositiveBand ? `${classification.nearestPositiveBand.label} (ΔE=${classification.nearestPositiveBand.deltaE})` : 'None'}`,
    `Nearest Negative Band: ${classification.nearestNegativeBand ? `${classification.nearestNegativeBand.label} (ΔE=${classification.nearestNegativeBand.deltaE})` : 'None'}`,
    `Image Quality Checks: overallPass=${qual.overallPass}, blurScore=${qual.blurScore}, meanLuminance=${qual.meanLuminance}, refCardConfidence=${qual.referenceCardConfidence}%, issues=${qual.issues.join('; ') || 'None'}`,
    '',
    'Write a concise 3-4 sentence technical forensic documentation note explaining:',
    '1. How the reference-card white-balance correction and CIELAB ΔE2000 comparison yielded the fixed deterministic category above.',
    '2. Any lighting, capture quality, or ambiguous chromogenic factors a supervising officer should examine during review.',
    '3. Remind the officer that this is an AI-assisted presumptive screening record and not confirmatory laboratory evidence.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'You are a forensic instrumentation documentation assistant for law-enforcement field officers using TRACE. STRICT RULES: (1) NEVER invent, change, or override the deterministic POSITIVE/NEGATIVE/INCONCLUSIVE/INVALID_IMAGE classification provided in the metrics. (2) NEVER claim a controlled substance has been conclusively identified. (3) Keep your explanation objective, concise (under 110 words), and strictly grounded in the supplied CIELAB, ΔE2000, and image-quality numbers.',
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('EMPTY_GEMINI_RESPONSE');
  }

  return {
    explanation: text,
    model: 'gemini-4-hydrogen',
  };
}
