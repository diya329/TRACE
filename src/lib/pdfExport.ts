import { jsPDF } from 'jspdf';
import type { EvidenceVerificationReport, FieldTest } from '../types/trace';

async function loadImageAsJpegDataUrl(src: string): Promise<string | null> {
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 640;
        const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  } catch {
    return null;
  }
}

export async function exportEvidencePdf(params: {
  test: FieldTest;
  agencyName: string;
  exportedAtUtc: string;
  verification?: EvidenceVerificationReport | null;
}): Promise<void> {
  const { test, agencyName, exportedAtUtc, verification } = params;
  const ev = test.evidenceRecord;
  const cls = test.classification;

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = 36;

  // Header Banner
  doc.setFillColor(16, 24, 39); // #101827
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setFillColor(32, 196, 216); // #20C4D8
  doc.rect(0, 82, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('TRACE — DIGITAL EVIDENCE RECORD', margin, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(`Test Recording, Analysis & Chain of Evidence  |  ${agencyName}`, margin, y + 24);
  doc.text(`Exported UTC: ${exportedAtUtc}  |  Record ID: ${test.testId}`, margin, y + 38);

  if (test.isSimulated) {
    doc.setFillColor(217, 119, 6);
    doc.roundedRect(pageWidth - margin - 145, 22, 145, 22, 3, 3, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('DEMONSTRATION ONLY', pageWidth - margin - 134, 36);
  }

  y = 104;

  // Disclaimer Box
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(217, 119, 6);
  doc.rect(margin, y, pageWidth - margin * 2, 36, 'FD');
  doc.setTextColor(120, 53, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('PRESUMPTIVE FIELD-TEST DISCLAIMER', margin + 10, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    'TRACE provides AI-assisted presumptive field-test interpretation. Results are not confirmatory laboratory findings.',
    margin + 10,
    y + 26
  );

  y += 50;

  // Section 1: Test & Officer Metadata + Photo Side-by-Side
  const leftColWidth = 300;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Field Test Registration & Officer Attestation', margin, y);
  y += 14;

  const kvRows: Array<[string, string]> = [
    ['Test ID', test.testId],
    ['Case Reference', test.caseReference],
    ['Officer', `${test.officerName} (${test.officerId})`],
    ['Kit ID / Type', `${test.kitId} — ${test.testType}`],
    ['Manufacturer', test.kitManufacturer],
    ['Sample Ref', test.sampleRef],
    ['UTC Recorded', test.registeredAtUtc],
    ['Location Source', test.locationSource === 'GPS' ? 'Device GPS (Not independently authenticated)' : 'Manual Entry Fallback (Unverified)'],
    [
      'Coordinates',
      test.gpsLatitude !== null && test.gpsLongitude !== null
        ? `${test.gpsLatitude.toFixed(6)}, ${test.gpsLongitude.toFixed(6)} (±${test.gpsAccuracyMeters ?? 'N/A'} m)`
        : 'Not recorded',
    ],
    ['Location Label', test.locationLabel || 'N/A'],
    ['Review Status', test.reviewStatus],
  ];

  doc.setFontSize(8.5);
  let rowY = y;
  for (const [k, v] of kvRows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(`${k}:`, margin, rowY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(v, leftColWidth - 95);
    doc.text(wrapped, margin + 95, rowY);
    rowY += Math.max(13, wrapped.length * 10 + 3);
  }

  // Test Photograph on Right
  if (test.capturedImage?.dataUrl) {
    const jpegData = await loadImageAsJpegDataUrl(test.capturedImage.dataUrl);
    if (jpegData) {
      const imgX = margin + leftColWidth + 16;
      const imgW = pageWidth - margin - imgX;
      const imgH = imgW * 0.75;
      doc.setDrawColor(203, 213, 225);
      doc.rect(imgX - 2, y - 4, imgW + 4, imgH + 18, 'S');
      doc.addImage(jpegData, 'JPEG', imgX, y - 2, imgW, imgH);
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Original Capture (${test.capturedImage.width}x${test.capturedImage.height})`,
        imgX + 2,
        y + imgH + 10
      );
    }
  }

  y = Math.max(rowY + 12, y + 175);

  // Section 2: Colorimetric Calibration & Presumptive Classification
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Reference-Card Calibration & Presumptive Classification', margin, y);
  y += 14;

  if (cls) {
    const clsRows: Array<[string, string]> = [
      ['Automated Result', `${cls.category} (${cls.confidence}% confidence)`],
      ['Reviewed Result', test.reviewedInterpretation || 'No separate human override recorded'],
      ['Profile Used', `${cls.profileName} (${cls.profileVersion})`],
      ['Calibration Status', `${cls.calibrationReport.status} — Illuminant est. ${cls.calibrationReport.lightingEstimateKelvin}K`],
      [
        'Calibrated CIELAB',
        `${cls.observedColorDescription}  |  HEX ${cls.calibrationReport.calibratedReactionHex}`,
      ],
      [
        'White-Balance Gains',
        `R=${cls.calibrationReport.whiteBalanceGains.r}, G=${cls.calibrationReport.whiteBalanceGains.g}, B=${cls.calibrationReport.whiteBalanceGains.b} | Mean ΔE2000: ${cls.calibrationReport.meanDeltaEBefore} → ${cls.calibrationReport.meanDeltaEAfter}`,
      ],
      ['Rationale', cls.rationale],
    ];

    doc.setFontSize(8.5);
    for (const [k, v] of clsRows) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(71, 85, 105);
      doc.text(`${k}:`, margin, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const wrapped = doc.splitTextToSize(v, pageWidth - margin * 2 - 110);
      doc.text(wrapped, margin + 110, y);
      y += Math.max(13, wrapped.length * 10.5 + 3);
    }
  }

  y += 10;

  // Section 3: Cryptographic Integrity & Ed25519 Signature
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Cryptographic Integrity & Digital Signature (Ed25519)', margin, y);
  y += 14;

  if (ev) {
    const cryptoRows: Array<[string, string]> = [
      ['Original Image SHA-256', ev.originalImageSha256],
      ['Calibrated Digest SHA-256', ev.calibratedImageSha256],
      ['Canonical Record SHA-256', ev.signature.canonicalPayloadHash],
      ['Signing Key ID', `${ev.signature.keyId} (${ev.signature.algorithm})`],
      ['Signed At (Server UTC)', ev.signature.signedAt],
      ['Ed25519 Signature (Hex)', ev.signature.signatureHex],
    ];

    if (verification) {
      cryptoRows.push([
        'Latest Verification',
        `Image: ${verification.imageIntegrity} | Signature: ${verification.digitalSignature} | Record: ${verification.recordIntegrity} (${verification.verificationTimestamp})`,
      ]);
    }

    doc.setFontSize(7.8);
    for (const [k, v] of cryptoRows) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(71, 85, 105);
      doc.text(`${k}:`, margin, y);
      doc.setFont('courier', 'normal');
      doc.setTextColor(15, 23, 42);
      const wrapped = doc.splitTextToSize(v, pageWidth - margin * 2 - 125);
      doc.text(wrapped, margin + 125, y);
      y += Math.max(12, wrapped.length * 9.5 + 3);
    }
  }

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Note: Cryptographic hashes prove record integrity since server signing; GPS coordinates and device timestamps are device-reported metadata.',
    margin,
    pageHeight - 30
  );
  doc.text(
    'TRACE — Test Recording, Analysis & Chain of Evidence  |  Not a substitute for confirmatory laboratory testing.',
    margin,
    pageHeight - 18
  );

  doc.save(`TRACE-Evidence-${test.testId}.pdf`);
}
