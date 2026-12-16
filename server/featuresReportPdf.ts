import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { REPORT_SECTIONS, SUMMARY_MATRIX } from '../src/data/featuresReportData.ts';

export async function generateFeaturesReportPdfBuffer(): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 52, bottom: 52, left: 48, right: 48 },
      bufferPages: true,
      info: {
        Title: 'Haro — Complete Application & Feature Report',
        Author: 'Haro AI Studio Application',
        Subject: 'Comprehensive guide to all features implemented in Haro',
        Creator: 'Haro PDF Report Generator',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const marginL = 48;
    const marginR = 48;
    const contentW = pageW - marginL - marginR;
    const bottomLimit = pageH - 58;

    const COLORS = {
      navy: '#0B1528',
      navyMid: '#132342',
      cyan: '#0891B2',
      cyanLight: '#ECFEFF',
      cyanBorder: '#A5F3FC',
      ink: '#0F172A',
      body: '#334155',
      muted: '#64748B',
      border: '#CBD5E1',
      surface: '#F8FAFC',
      white: '#FFFFFF',
    };

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > bottomLimit) {
        doc.addPage();
        doc.y = 58;
      }
    };

    // ========================================================================
    // PAGE 1: EXECUTIVE COVER BANNER & OVERVIEW
    // ========================================================================
    const titleText = 'Haro — Interactive AI Voice, Exam & STEM Studio';
    const subtitleText =
      'Complete feature-by-feature guide covering live talking avatars, Universal Exam & Interview Test Studio, interactive STEM visualizers, formal automata, isolated code execution, multimodal vision, real-time widgets, and persistent study exports.';

    const titleH = doc.font('Helvetica-Bold').fontSize(22).heightOfString(titleText, {
      width: contentW,
      lineGap: 2,
    });
    const subtitleY = 58 + titleH + 8;
    const subtitleH = doc.font('Helvetica').fontSize(10.2).heightOfString(subtitleText, {
      width: contentW,
      lineGap: 3,
    });
    const bannerHeight = Math.max(176, subtitleY + subtitleH + 22);

    doc.save();
    doc.rect(0, 0, pageW, bannerHeight).fill(COLORS.navy);
    doc.rect(0, bannerHeight - 4, pageW, 4).fill(COLORS.cyan);

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#22D3EE')
      .text('APPLICATION CAPABILITY & ARCHITECTURE REPORT', marginL, 34, {
        characterSpacing: 1.4,
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor(COLORS.white)
      .text(titleText, marginL, 58, {
        width: contentW,
        lineGap: 2,
      });

    doc
      .font('Helvetica')
      .fontSize(10.2)
      .fillColor('#CBD5E1')
      .text(subtitleText, marginL, subtitleY, {
        width: contentW,
        lineGap: 3,
      });
    doc.restore();

    doc.y = bannerHeight + 18;

    // 4 Highlight Metric Boxes
    const statCards = [
      { value: '10 Modules', label: 'Core Feature Pillars' },
      { value: '11 Languages', label: 'Voice & Auto-Detect' },
      { value: '5 Test Formats', label: '0-10 Question Studio' },
      { value: '6 Sim Modes', label: 'Algorithms & Automata' },
    ];
    const gap = 10;
    const cardW = (contentW - gap * 3) / 4;
    const cardH = 54;
    const statsY = doc.y;

    statCards.forEach((stat, idx) => {
      const x = marginL + idx * (cardW + gap);
      doc.save();
      doc.roundedRect(x, statsY, cardW, cardH, 6).fillAndStroke(COLORS.surface, COLORS.border);
      doc.rect(x, statsY, cardW, 3).fill(COLORS.cyan);
      doc
        .font('Helvetica-Bold')
        .fontSize(12.5)
        .fillColor(COLORS.navy)
        .text(stat.value, x + 10, statsY + 13, { width: cardW - 20 });
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor(COLORS.muted)
        .text(stat.label, x + 10, statsY + 32, { width: cardW - 20 });
      doc.restore();
    });

    doc.y = statsY + cardH + 18;

    // Quick Contents Index Card (dynamically measured rows so nothing wraps or overflows)
    doc.save();
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(COLORS.navy)
      .text('What Is Included in This Report', marginL, doc.y);
    doc.moveDown(0.4);

    const tocTop = doc.y;
    const colGap = 16;
    const colW = (contentW - 28 - colGap) / 2;
    const half = Math.ceil(REPORT_SECTIONS.length / 2);
    const leftItems = REPORT_SECTIONS.slice(0, half);
    const rightItems = REPORT_SECTIONS.slice(half);

    const rowHeights: number[] = [];
    for (let r = 0; r < half; r++) {
      const lTitle = leftItems[r]?.title || '';
      const rTitle = rightItems[r]?.title || '';
      const lh = lTitle
        ? doc.font('Helvetica-Bold').fontSize(8.8).heightOfString(lTitle, { width: colW - 24, lineGap: 1.5 })
        : 0;
      const rh = rTitle
        ? doc.font('Helvetica-Bold').fontSize(8.8).heightOfString(rTitle, { width: colW - 24, lineGap: 1.5 })
        : 0;
      rowHeights.push(Math.max(lh, rh, 12) + 8);
    }

    const totalTocInnerH = rowHeights.reduce((a, b) => a + b, 0);
    const tocBoxH = totalTocInnerH + 18;

    doc.roundedRect(marginL, tocTop, contentW, tocBoxH, 6).fillAndStroke(COLORS.surface, COLORS.border);

    let cursorY = tocTop + 12;
    for (let r = 0; r < half; r++) {
      const leftSec = leftItems[r];
      const rightSec = rightItems[r];
      if (leftSec) {
        const lx = marginL + 14;
        doc.font('Helvetica-Bold').fontSize(8.8).fillColor(COLORS.cyan).text(leftSec.number, lx, cursorY, { width: 18 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.8)
          .fillColor(COLORS.ink)
          .text(leftSec.title, lx + 20, cursorY, { width: colW - 24, lineGap: 1.5 });
      }
      if (rightSec) {
        const rx = marginL + 14 + colW + colGap;
        doc.font('Helvetica-Bold').fontSize(8.8).fillColor(COLORS.cyan).text(rightSec.number, rx, cursorY, { width: 18 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.8)
          .fillColor(COLORS.ink)
          .text(rightSec.title, rx + 20, cursorY, { width: colW - 24, lineGap: 1.5 });
      }
      cursorY += rowHeights[r];
    }
    doc.restore();

    doc.y = tocTop + tocBoxH + 16;

    // Architecture Note
    doc.save();
    const noteY = doc.y;
    const noteText =
      'Architecture Overview: Haro combines a React 19 + TypeScript + Tailwind CSS frontend (with KaTeX, Mermaid, and Lucide UI) and a Node.js + Express + WebSocket backend powered by Gemini models with multi-key rotation, rate-limit cooldown handling, live web search grounding, isolated Python/JS sandboxing, and persistent local storage for sessions, notes, memory, and exam tests.';
    const noteTextH = doc.font('Helvetica').fontSize(9).heightOfString(noteText, {
      width: contentW - 24,
      lineGap: 3,
    });
    const noteBoxH = noteTextH + 20;
    doc.roundedRect(marginL, noteY, contentW, noteBoxH, 6).fillAndStroke(COLORS.cyanLight, COLORS.cyanBorder);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLORS.ink)
      .text(noteText, marginL + 12, noteY + 10, { width: contentW - 24, lineGap: 3 });
    doc.restore();

    doc.y = noteY + noteBoxH + 16;

    // ========================================================================
    // DETAILED FEATURE SECTIONS (01 - 10)
    // ========================================================================
    for (const section of REPORT_SECTIONS) {
      // Check enough space for section header + overview + first item so header is never orphaned
      const overviewH = doc.font('Helvetica').fontSize(9.5).heightOfString(section.overview, {
        width: contentW,
        lineGap: 2.5,
      });
      ensureSpace(95 + overviewH);

      // Section Header Block
      const headerY = doc.y;
      doc.save();
      doc.rect(marginL, headerY + 2, 4, 28).fill(COLORS.cyan);
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor(COLORS.cyan)
        .text(`SECTION ${section.number}`, marginL + 12, headerY + 1, { characterSpacing: 0.8 });
      doc
        .font('Helvetica-Bold')
        .fontSize(14.5)
        .fillColor(COLORS.navy)
        .text(section.title, marginL + 12, headerY + 13, { width: contentW - 14 });
      doc.restore();

      doc.y = headerY + 34;

      doc
        .font('Helvetica-Oblique')
        .fontSize(9.2)
        .fillColor(COLORS.muted)
        .text(section.tagline, marginL, doc.y, { width: contentW });
      doc.moveDown(0.35);

      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(COLORS.body)
        .text(section.overview, marginL, doc.y, { width: contentW, lineGap: 2.5 });
      doc.moveDown(0.55);

      // Feature Item Cards
      for (const item of section.items) {
        const titleH = doc.font('Helvetica-Bold').fontSize(9.6).heightOfString(item.name, {
          width: contentW - 28,
        });
        const descH = doc.font('Helvetica').fontSize(9).heightOfString(item.description, {
          width: contentW - 28,
          lineGap: 2.2,
        });
        const itemBoxH = titleH + descH + 18;
        ensureSpace(itemBoxH + 8);

        const boxY = doc.y;
        doc.save();
        doc.roundedRect(marginL, boxY, contentW, itemBoxH, 5).fillAndStroke(COLORS.surface, '#E2E8F0');
        doc.circle(marginL + 11, boxY + 13, 2.5).fill(COLORS.cyan);

        doc
          .font('Helvetica-Bold')
          .fontSize(9.6)
          .fillColor(COLORS.ink)
          .text(item.name, marginL + 20, boxY + 8, { width: contentW - 28 });

        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLORS.body)
          .text(item.description, marginL + 20, boxY + 8 + titleH + 3, {
            width: contentW - 28,
            lineGap: 2.2,
          });
        doc.restore();

        doc.y = boxY + itemBoxH + 7;
      }

      // "How to Use" Callout Strip
      const tipText = `Try it: ${section.howToUse}`;
      const tipH = doc.font('Helvetica').fontSize(8.8).heightOfString(tipText, {
        width: contentW - 24,
        lineGap: 2,
      });
      const tipBoxH = tipH + 14;
      ensureSpace(tipBoxH + 16);

      const tipY = doc.y + 1;
      doc.save();
      doc.roundedRect(marginL, tipY, contentW, tipBoxH, 5).fillAndStroke(COLORS.cyanLight, COLORS.cyanBorder);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor(COLORS.cyan)
        .text('Try it: ', marginL + 12, tipY + 7, { continued: true, width: contentW - 24 })
        .font('Helvetica')
        .fillColor(COLORS.ink)
        .text(section.howToUse, { lineGap: 2 });
      doc.restore();

      doc.y = tipY + tipBoxH + 18;
    }

    // ========================================================================
    // FINAL SECTION: QUICK-REFERENCE FEATURE MATRIX TABLE
    // ========================================================================
    ensureSpace(160);
    const matrixHeaderY = doc.y;
    doc.save();
    doc.rect(marginL, matrixHeaderY + 2, 4, 24).fill(COLORS.cyan);
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor(COLORS.navy)
      .text('Quick-Reference Feature Matrix', marginL + 12, matrixHeaderY + 3);
    doc.restore();
    doc.y = matrixHeaderY + 34;

    const col1W = 115;
    const col2W = 145;
    const col3W = contentW - col1W - col2W;

    const drawTableHeader = (y: number) => {
      doc.save();
      doc.rect(marginL, y, contentW, 24).fill(COLORS.navy);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor(COLORS.white)
        .text('Feature Area', marginL + 8, y + 7, { width: col1W - 14 })
        .text('Where to Find It', marginL + col1W + 8, y + 7, { width: col2W - 14 })
        .text('Key Capabilities', marginL + col1W + col2W + 8, y + 7, { width: col3W - 14 });
      doc.restore();
      return y + 24;
    };

    doc.y = drawTableHeader(doc.y);

    SUMMARY_MATRIX.forEach((row, idx) => {
      const h1 = doc.font('Helvetica-Bold').fontSize(8.6).heightOfString(row.area, { width: col1W - 14 });
      const h2 = doc.font('Helvetica').fontSize(8.5).heightOfString(row.surface, { width: col2W - 14 });
      const h3 = doc.font('Helvetica').fontSize(8.5).heightOfString(row.keyCapabilities, { width: col3W - 14 });
      const rowH = Math.max(h1, h2, h3) + 14;

      if (doc.y + rowH > bottomLimit) {
        doc.addPage();
        doc.y = drawTableHeader(58);
      }

      const ry = doc.y;
      doc.save();
      doc
        .rect(marginL, ry, contentW, rowH)
        .fillAndStroke(idx % 2 === 0 ? COLORS.white : COLORS.surface, '#E2E8F0');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.6)
        .fillColor(COLORS.navy)
        .text(row.area, marginL + 8, ry + 7, { width: col1W - 14 });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLORS.muted)
        .text(row.surface, marginL + col1W + 8, ry + 7, { width: col2W - 14 });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLORS.body)
        .text(row.keyCapabilities, marginL + col1W + col2W + 8, ry + 7, { width: col3W - 14 });
      doc.restore();

      doc.y = ry + rowH;
    });

    // ========================================================================
    // STAMP HEADERS & FOOTERS ON ALL PAGES
    // ========================================================================
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    const generatedStamp = new Date().toISOString().slice(0, 10);

    for (let i = 0; i < totalPages; i++) {
      doc.switchToPage(range.start + i);
      const prevBottom = doc.page.margins.bottom;
      const prevTop = doc.page.margins.top;
      doc.page.margins.bottom = 0;
      doc.page.margins.top = 0;

      if (i > 0) {
        doc
          .save()
          .font('Helvetica')
          .fontSize(8)
          .fillColor(COLORS.muted)
          .text('Haro — Complete Application & Feature Report', marginL, 24, {
            width: contentW - 80,
            lineBreak: false,
          })
          .moveTo(marginL, 38)
          .lineTo(pageW - marginR, 38)
          .lineWidth(0.5)
          .strokeColor('#E2E8F0')
          .stroke()
          .restore();
      }

      doc
        .save()
        .moveTo(marginL, pageH - 40)
        .lineTo(pageW - marginR, pageH - 40)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke()
        .font('Helvetica')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(`Generated ${generatedStamp}  •  Haro Voice, Exam & STEM Studio`, marginL, pageH - 30, {
          width: contentW - 90,
          lineBreak: false,
        })
        .text(`Page ${i + 1} of ${totalPages}`, marginL, pageH - 30, {
          width: contentW,
          align: 'right',
          lineBreak: false,
        })
        .restore();

      doc.page.margins.bottom = prevBottom;
      doc.page.margins.top = prevTop;
    }

    doc.end();
  });
}

export async function ensureFeaturesReportPdfFile(rootDir: string): Promise<string> {
  const publicDir = path.resolve(rootDir, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }
  const outPath = path.join(publicDir, 'Haro_App_Features_Report.pdf');
  const buf = await generateFeaturesReportPdfBuffer();
  fs.writeFileSync(outPath, buf);
  return outPath;
}
