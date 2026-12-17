import type {
  CalibrationPatchObservation,
  CalibrationReport,
  ClassificationProfile,
  ClassificationResult,
  ImageQualityReport,
  PresumptiveCategory,
  ReferenceCardConfig,
} from '../src/types/trace.ts';

export interface ClientColorTelemetry {
  blurScore: number;
  meanLuminance: number;
  overexposedRatio: number;
  underexposedRatio: number;
  referenceCardVisible: boolean;
  referenceCardConfidence: number;
  testAreaVisible: boolean;
  sampledPatches: Array<{
    patchId: string;
    observedRgb: [number, number, number];
  }>;
  rawReactionRgb: [number, number, number];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function rgbToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Converts sRGB [0..255] to CIELAB (D65 illuminant, 2 deg observer).
 */
export function rgbToLab(rgb: [number, number, number]): [number, number, number] {
  const lin = rgb.map((c) => {
    const s = clamp(c, 0, 255) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });

  const x = (lin[0] * 0.4124564 + lin[1] * 0.3575761 + lin[2] * 0.1804375) / 0.95047;
  const y = (lin[0] * 0.2126729 + lin[1] * 0.7151522 + lin[2] * 0.072175) / 1.0;
  const z = (lin[0] * 0.0193339 + lin[1] * 0.119192 + lin[2] * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  const L = Number((116 * fy - 16).toFixed(2));
  const a = Number((500 * (fx - fy)).toFixed(2));
  const b = Number((200 * (fy - fz)).toFixed(2));
  return [L, a, b];
}

/**
 * Deterministic CIEDE2000 color difference (Delta E 2000).
 */
export function deltaE2000(
  lab1: [number, number, number],
  lab2: [number, number, number]
): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const avgL = (L1 + L2) / 2;
  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const avgC = (C1 + C2) / 2;
  const avgC7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + Math.pow(25, 7))));

  const a1p = a1 * (1 + G);
  const a2p = a2 * (1 + G);
  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);
  const avgCp = (C1p + C2p) / 2;

  const atan2Deg = (y: number, x: number) => {
    if (x === 0 && y === 0) return 0;
    const deg = (Math.atan2(y, x) * 180) / Math.PI;
    return deg >= 0 ? deg : deg + 360;
  };

  const h1p = atan2Deg(b1, a1p);
  const h2p = atan2Deg(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(((dhp / 2) * Math.PI) / 180);

  let avgHp = h1p + h2p;
  if (C1p * C2p === 0) {
    avgHp = h1p + h2p;
  } else if (Math.abs(h1p - h2p) <= 180) {
    avgHp = (h1p + h2p) / 2;
  } else if (h1p + h2p < 360) {
    avgHp = (h1p + h2p + 360) / 2;
  } else {
    avgHp = (h1p + h2p - 360) / 2;
  }

  const rad = (deg: number) => (deg * Math.PI) / 180;
  const T =
    1 -
    0.17 * Math.cos(rad(avgHp - 30)) +
    0.24 * Math.cos(rad(2 * avgHp)) +
    0.32 * Math.cos(rad(3 * avgHp + 6)) -
    0.2 * Math.cos(rad(4 * avgHp - 63));

  const dTheta = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
  const avgCp7 = Math.pow(avgCp, 7);
  const RC = 2 * Math.sqrt(avgCp7 / (avgCp7 + Math.pow(25, 7)));
  const avgLMinus50Sq = Math.pow(avgL - 50, 2);
  const SL = 1 + (0.015 * avgLMinus50Sq) / Math.sqrt(20 + avgLMinus50Sq);
  const SC = 1 + 0.045 * avgCp;
  const SH = 1 + 0.015 * avgCp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;

  const dE = Math.sqrt(
    Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH)
  );
  return Number(dE.toFixed(2));
}

function describeLabColor(lab: [number, number, number]): string {
  const [L, a, b] = lab;
  const chroma = Math.sqrt(a * a + b * b);
  if (chroma < 8) {
    if (L > 78) return 'Colorless / Clear pale translucent';
    if (L > 48) return 'Neutral light gray / translucent';
    return 'Dark neutral / charcoal';
  }
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  let hueName = 'neutral';
  if (hue >= 340 || hue < 20) hueName = 'crimson-red';
  else if (hue < 55) hueName = 'orange-amber';
  else if (hue < 95) hueName = 'yellow-ochre';
  else if (hue < 165) hueName = 'green-olive';
  else if (hue < 215) hueName = 'cyan-teal';
  else if (hue < 265) hueName = 'cobalt-blue';
  else if (hue < 310) hueName = 'violet-purple';
  else hueName = 'magenta-pink';

  const lightnessWord = L < 35 ? 'Deep' : L < 65 ? 'Medium' : 'Pale';
  return `${lightnessWord} ${hueName} (L*=${L.toFixed(1)}, a*=${a.toFixed(1)}, b*=${b.toFixed(1)})`;
}

export function runDeterministicClassification(params: {
  testId: string;
  telemetry: ClientColorTelemetry;
  profile: ClassificationProfile;
  referenceCard: ReferenceCardConfig;
  minBlurThreshold: number;
  isReferenceCardOnly?: boolean;
}): ClassificationResult {
  const { testId, telemetry, profile, referenceCard, minBlurThreshold, isReferenceCardOnly } = params;

  const issues: string[] = [];
  const blurPass = telemetry.blurScore >= minBlurThreshold;
  if (!blurPass) {
    issues.push(
      `Excessive motion blur or out-of-focus capture (sharpness ${telemetry.blurScore.toFixed(1)} < threshold ${minBlurThreshold}).`
    );
  }
  const lightingPass = telemetry.meanLuminance >= 48 && telemetry.meanLuminance <= 228;
  if (!lightingPass) {
    issues.push(
      `Lighting luminance outside acceptable range (mean ${telemetry.meanLuminance.toFixed(0)}/255).`
    );
  }
  const overexposurePass = telemetry.overexposedRatio <= 0.18;
  if (!overexposurePass) {
    issues.push(
      `Overexposure highlight clipping detected (${(telemetry.overexposedRatio * 100).toFixed(1)}% clipped pixels).`
    );
  }
  const underexposurePass = telemetry.underexposedRatio <= 0.45;
  if (!underexposurePass) {
    issues.push(
      `Underexposure shadow loss detected (${(telemetry.underexposedRatio * 100).toFixed(1)}% dark pixels).`
    );
  }
  if (!telemetry.referenceCardVisible || telemetry.referenceCardConfidence < 60) {
    issues.push(
      'Reference colour calibration card was not reliably detected within frame. Automated classification halted.'
    );
  }
  if (!telemetry.testAreaVisible) {
    issues.push('Colorimetric test reaction area could not be clearly isolated.');
  }

  const qualityReport: ImageQualityReport = {
    overallPass:
      blurPass &&
      lightingPass &&
      overexposurePass &&
      underexposurePass &&
      telemetry.referenceCardVisible &&
      telemetry.referenceCardConfidence >= 60 &&
      telemetry.testAreaVisible,
    blurScore: Number(telemetry.blurScore.toFixed(1)),
    blurPass,
    meanLuminance: Number(telemetry.meanLuminance.toFixed(1)),
    lightingPass,
    overexposedRatio: Number(telemetry.overexposedRatio.toFixed(3)),
    overexposurePass,
    underexposedRatio: Number(telemetry.underexposedRatio.toFixed(3)),
    underexposurePass,
    referenceCardVisible: telemetry.referenceCardVisible,
    referenceCardConfidence: Number(telemetry.referenceCardConfidence.toFixed(1)),
    testAreaVisible: telemetry.testAreaVisible,
    issues,
  };

  // Compute white-balance gain factors from neutral reference patches (White + Gray)
  const patchMap = new Map(telemetry.sampledPatches.map((p) => [p.patchId, p.observedRgb]));
  const whiteSpec = referenceCard.patches.find((p) => p.id === 'white') || referenceCard.patches[0];
  const graySpec = referenceCard.patches.find((p) => p.id === 'gray') || referenceCard.patches[1];

  const obsWhite = patchMap.get(whiteSpec.id) || whiteSpec.expectedRgb;
  const obsGray = graySpec ? patchMap.get(graySpec.id) || graySpec.expectedRgb : whiteSpec.expectedRgb;

  const avgExpR = (whiteSpec.expectedRgb[0] + (graySpec?.expectedRgb[0] ?? whiteSpec.expectedRgb[0])) / 2;
  const avgExpG = (whiteSpec.expectedRgb[1] + (graySpec?.expectedRgb[1] ?? whiteSpec.expectedRgb[1])) / 2;
  const avgExpB = (whiteSpec.expectedRgb[2] + (graySpec?.expectedRgb[2] ?? whiteSpec.expectedRgb[2])) / 2;

  const avgObsR = Math.max(20, (obsWhite[0] + obsGray[0]) / 2);
  const avgObsG = Math.max(20, (obsWhite[1] + obsGray[1]) / 2);
  const avgObsB = Math.max(20, (obsWhite[2] + obsGray[2]) / 2);

  const gainR = Number(clamp(avgExpR / avgObsR, 0.72, 1.42).toFixed(3));
  const gainG = Number(clamp(avgExpG / avgObsG, 0.72, 1.42).toFixed(3));
  const gainB = Number(clamp(avgExpB / avgObsB, 0.72, 1.42).toFixed(3));

  const applyGain = (rgb: [number, number, number]): [number, number, number] => [
    Math.round(clamp(rgb[0] * gainR, 0, 255)),
    Math.round(clamp(rgb[1] * gainG, 0, 255)),
    Math.round(clamp(rgb[2] * gainB, 0, 255)),
  ];

  const patchObservations: CalibrationPatchObservation[] = referenceCard.patches.map((spec) => {
    const obs = patchMap.get(spec.id) || spec.expectedRgb;
    const corrected = applyGain(obs);
    const dBefore = deltaE2000(rgbToLab(obs), spec.expectedLab);
    const dAfter = deltaE2000(rgbToLab(corrected), spec.expectedLab);
    return {
      patchId: spec.id,
      patchName: spec.name,
      expectedRgb: spec.expectedRgb,
      observedRgb: obs,
      correctedRgb: corrected,
      deltaEBefore: dBefore,
      deltaEAfter: dAfter,
    };
  });

  const meanDeltaEBefore = Number(
    (
      patchObservations.reduce((acc, p) => acc + p.deltaEBefore, 0) /
      Math.max(1, patchObservations.length)
    ).toFixed(2)
  );
  const meanDeltaEAfter = Number(
    (
      patchObservations.reduce((acc, p) => acc + p.deltaEAfter, 0) /
      Math.max(1, patchObservations.length)
    ).toFixed(2)
  );

  // Estimate correlated color temperature from R/B ratio
  const rbRatio = avgObsR / Math.max(1, avgObsB);
  const lightingEstimateKelvin = Math.round(clamp(6500 / Math.pow(rbRatio, 1.35), 2700, 8200));

  const calibratedReactionRgb = applyGain(telemetry.rawReactionRgb);
  const calibratedReactionLab = rgbToLab(calibratedReactionRgb);
  const calibratedReactionHex = rgbToHex(calibratedReactionRgb);

  const calibrationStatus: CalibrationReport['status'] = !telemetry.referenceCardVisible ||
  telemetry.referenceCardConfidence < 60
    ? 'FAILED_CARD_NOT_DETECTED'
    : !qualityReport.overallPass
      ? 'FAILED_QUALITY'
      : 'CALIBRATED';

  const calibrationReport: CalibrationReport = {
    status: calibrationStatus,
    referenceCardId: referenceCard.id,
    referenceCardVersion: referenceCard.version,
    whiteBalanceGains: { r: gainR, g: gainG, b: gainB },
    lightingEstimateKelvin,
    meanDeltaEBefore,
    meanDeltaEAfter,
    patchObservations,
    rawReactionRgb: telemetry.rawReactionRgb,
    calibratedReactionRgb,
    calibratedReactionHex,
    calibratedReactionLab,
  };

  const observedColorDescription = describeLabColor(calibratedReactionLab);

  // If quality or reference card fails -> strictly INVALID_IMAGE (never classify uncalibrated imagery)
  if (!qualityReport.overallPass || calibrationStatus !== 'CALIBRATED') {
    return {
      id: `CLS-${testId}`,
      testId,
      profileId: profile.id,
      profileVersion: profile.version,
      profileName: profile.name,
      isDemoProfile: profile.isDemoProfile,
      category: 'INVALID_IMAGE',
      confidence: 0,
      observedColorDescription,
      rationale: `Automated classification stopped: ${issues.join(' ')} Recapture required with the full colorimetric reaction region and reference card visible under even lighting.`,
      qualityReport,
      calibrationReport,
      analysedAt: new Date().toISOString(),
    };
  }

  if (isReferenceCardOnly) {
    return {
      id: `CLS-${testId}`,
      testId,
      profileId: profile.id,
      profileVersion: profile.version,
      profileName: profile.name,
      isDemoProfile: profile.isDemoProfile,
      category: 'INCONCLUSIVE',
      confidence: 0,
      observedColorDescription: 'Reference Calibration Card Only (No Reagent Sample)',
      rationale: `Reference colour card calibration completed cleanly (${referenceCard.id}, illuminant ${lightingEstimateKelvin}K, mean reference ΔE2000 ${meanDeltaEBefore} → ${meanDeltaEAfter}). Because this synthetic demonstration sample contains only a calibration target and no reagent reaction vessel, no presumptive positive or negative result is issued.`,
      qualityReport,
      calibrationReport,
      analysedAt: new Date().toISOString(),
    };
  }

  // Evaluate calibrated CIELAB against kit-specific positive & negative bands
  const posScored = profile.positiveBands
    .map((band) => ({
      band,
      deltaE: deltaE2000(calibratedReactionLab, band.targetLab),
    }))
    .sort((a, b) => a.deltaE - b.deltaE);

  const negScored = profile.negativeBands
    .map((band) => ({
      band,
      deltaE: deltaE2000(calibratedReactionLab, band.targetLab),
    }))
    .sort((a, b) => a.deltaE - b.deltaE);

  const bestPos = posScored[0];
  const bestNeg = negScored[0];

  let category: PresumptiveCategory = 'INCONCLUSIVE';
  let confidence = 0;
  let rationale = '';

  const posMatches = bestPos && bestPos.deltaE <= bestPos.band.maxDeltaE;
  const negMatches = bestNeg && bestNeg.deltaE <= bestNeg.band.maxDeltaE;

  if (posMatches && (!negMatches || bestPos.deltaE < bestNeg.deltaE - 4)) {
    const closeness = clamp(1 - bestPos.deltaE / (bestPos.band.maxDeltaE * 1.45), 0.35, 0.98);
    const calPenalty = meanDeltaEAfter > 18 ? 0.1 : 0;
    confidence = Number(clamp((closeness - calPenalty) * 100, 0, 98.5).toFixed(1));
    if (confidence >= profile.minConfidenceForCall) {
      category = 'POSITIVE';
      rationale = `Calibrated reaction colour (${observedColorDescription}) matched configured kit profile "${profile.name}" (${profile.version}) band "${bestPos.band.label}" with ΔE2000 = ${bestPos.deltaE} (threshold ≤ ${bestPos.band.maxDeltaE}). Nearest negative control band was ΔE2000 = ${bestNeg ? bestNeg.deltaE : 'N/A'}. Presumptive field screening result only; requires confirmatory laboratory analysis.`;
    } else {
      category = 'INCONCLUSIVE';
      rationale = `Calibrated reaction fell near "${bestPos.band.label}" (ΔE2000 = ${bestPos.deltaE}) but calculated confidence (${confidence}%) is below the configured minimum threshold (${profile.minConfidenceForCall}%). Flagged as INCONCLUSIVE for supervisor review.`;
    }
  } else if (negMatches && (!posMatches || bestNeg.deltaE < bestPos.deltaE - 4)) {
    const closeness = clamp(1 - bestNeg.deltaE / (bestNeg.band.maxDeltaE * 1.45), 0.35, 0.98);
    const calPenalty = meanDeltaEAfter > 18 ? 0.1 : 0;
    confidence = Number(clamp((closeness - calPenalty) * 100, 0, 98.5).toFixed(1));
    if (confidence >= profile.minConfidenceForCall) {
      category = 'NEGATIVE';
      rationale = `Calibrated reaction colour (${observedColorDescription}) matched configured negative control band "${bestNeg.band.label}" for "${profile.name}" (${profile.version}) with ΔE2000 = ${bestNeg.deltaE} (threshold ≤ ${bestNeg.band.maxDeltaE}). Distance to nearest presumptive positive band was ΔE2000 = ${bestPos ? bestPos.deltaE : 'N/A'}.`;
    } else {
      category = 'INCONCLUSIVE';
      rationale = `Calibrated reaction approximated negative control (ΔE2000 = ${bestNeg.deltaE}) with confidence ${confidence}% below minimum threshold ${profile.minConfidenceForCall}%. Classified as INCONCLUSIVE.`;
    }
  } else {
    const minDist = Math.min(bestPos?.deltaE ?? 99, bestNeg?.deltaE ?? 99);
    confidence = Number(clamp(Math.max(18, 62 - minDist * 0.8), 12, 64).toFixed(1));
    category = 'INCONCLUSIVE';
    rationale = `Observed calibrated colour (${observedColorDescription}) did not fall cleanly within any configured positive band (nearest ΔE2000 = ${bestPos ? bestPos.deltaE : 'N/A'} vs limit ${bestPos?.band.maxDeltaE ?? 'N/A'}) or negative control band (nearest ΔE2000 = ${bestNeg ? bestNeg.deltaE : 'N/A'} vs limit ${bestNeg?.band.maxDeltaE ?? 'N/A'}) for profile "${profile.name}" (${profile.version}). Automatically marked INCONCLUSIVE for authorized human review.`;
  }

  return {
    id: `CLS-${testId}`,
    testId,
    profileId: profile.id,
    profileVersion: profile.version,
    profileName: profile.name,
    isDemoProfile: profile.isDemoProfile,
    category,
    confidence,
    nearestPositiveBand: bestPos
      ? {
          label: bestPos.band.label,
          deltaE: bestPos.deltaE,
          swatchHex: bestPos.band.swatchHex,
        }
      : undefined,
    nearestNegativeBand: bestNeg
      ? {
          label: bestNeg.band.label,
          deltaE: bestNeg.deltaE,
          swatchHex: bestNeg.band.swatchHex,
        }
      : undefined,
    observedColorDescription,
    rationale,
    qualityReport,
    calibrationReport,
    analysedAt: new Date().toISOString(),
  };
}
