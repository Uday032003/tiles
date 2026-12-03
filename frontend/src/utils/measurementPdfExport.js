import { jsPDF } from 'jspdf';
import { getOutputUnitLabel } from './formatters.js';

const STANDARD_ROOM_DEFAULTS = {
  hall: { length: 10, width: 10 },
  kitchen: { length: 10, width: 12 },
  'master bedroom': { length: 10, width: 12 },
  'master bathroom': { length: 5, width: 8 },
  'children bedroom': { length: 10, width: 12 },
  'children bathroom': { length: 5, width: 7 },
  parking: { length: 12, width: 16 },
  balcony: { length: 5, width: 10 },
  elevation: { length: 10, width: 15 },
  'front elevation': { length: 10, width: 15 },
  'elevation tiles': { length: 10, width: 15 },
  'pooja room': { length: 6, width: 6 },
  dining: { length: 10, width: 10 },
  'outside bathroom': { length: 4, width: 5 },
  terrace: { length: 15, width: 20 },
};

function getSurfaceLabelForExport(m, roomName = '') {
  if (
    m.surfaceRole === 'WALL' ||
    m.workTypeCode === 'WALL_TILES' ||
    m.workTypeName?.toLowerCase() === 'wall tiles'
  ) {
    return 'Walls';
  }
  if (
    m.surfaceRole === 'FLOOR' ||
    m.workTypeCode === 'FLOOR_TILES' ||
    m.workTypeName?.toLowerCase() === 'floor tiles'
  ) {
    return 'Floor';
  }
  if (m.name && roomName) {
    const escaped = roomName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = m.name
      .replace(new RegExp(`^${escaped}\\s*`, 'i'), '')
      .replace(/\s*#\d+$/, '')
      .trim();
    if (stripped) return stripped;
  }
  return (m.workTypeName || m.surfaceRole || 'Floor').replace(/\s*#\d+$/, '').trim();
}

export function formatMeasurementDimensionsForExport(m) {
  if (!m) return '-';
  if (m.combinedDimensions) return m.combinedDimensions;
  if (m.isStaircase || m.staircase || m.surfaceRole === 'STAIRCASE' || m.workTypeCode === 'GRANITE_STAIRCASE') {
    const s = m.staircase || m;
    const steps = s.treadCount ?? s.tread_count ?? s.stepCount ?? s.stepsCount ?? m.lengthRaw ?? 0;
    return `${steps} steps`;
  }
  if (m.segments && m.segments.length > 0) {
    return m.segments
      .map((seg) => {
        const w = seg.widthRaw ?? (seg.widthFt != null ? seg.widthFt : '') ?? seg.width ?? '';
        const l = seg.lengthRaw ?? (seg.lengthFt != null ? seg.lengthFt : '') ?? seg.length ?? '';
        return w && l ? `${w} x ${l} ft` : l || w || '';
      })
      .filter(Boolean)
      .join(' + ');
  }

  const isDirectArea =
    m.inputMethod === 'DIRECT_AREA' ||
    (!m.lengthRaw && !m.widthRaw && !m.lengthFt && !m.widthFt && !m.length && !m.width && Number(m.directArea || 0) > 0);
  if (isDirectArea) {
    const areaVal = Number(m.directArea || m.netArea || 0);
    return areaVal > 0 ? `${Math.round(areaVal * 100) / 100} sq ft` : '-';
  }

  const rawWid = m.widthRaw ?? (m.widthFt !== null && m.widthFt !== undefined ? m.widthFt : '') ?? m.width ?? '';
  const rawLen = m.lengthRaw ?? (m.lengthFt !== null && m.lengthFt !== undefined ? m.lengthFt : '') ?? m.length ?? '';
  const qty = Number(m.quantity || 1);
  const qtyStr = qty > 1 ? ` (qty ${qty})` : '';

  const widStr = String(rawWid).trim();
  const lenStr = String(rawLen).trim();

  if (widStr && lenStr) {
    return `${widStr} x ${lenStr} ft${qtyStr}`;
  }
  if (lenStr) {
    return `${lenStr} ft${qtyStr}`;
  }
  if (widStr) {
    return `${widStr} ft${qtyStr}`;
  }
  return '-';
}

function resolveFloorMeasurementsForExport(floor) {
  const flatItems = (floor.rooms || [])
    .filter((r) => !r.name?.toLowerCase().includes('stair'))
    .flatMap((r) => {
      const rMeas = (r.measurements || []).filter(
        (m) => !m.isStaircase && m.surfaceRole !== 'STAIRCASE' && m.workTypeCode !== 'GRANITE_STAIRCASE'
      );

      if (rMeas.length > 0) {
        return rMeas.map((m) => {
          const isDirect =
            m.inputMethod === 'DIRECT_AREA' ||
            (!m.lengthRaw && !m.widthRaw && !m.lengthFt && !m.widthFt && Number(m.directArea || 0) > 0);
          const surfaceLabel = getSurfaceLabelForExport(m, r.name);
          if (isDirect) {
            return { ...m, roomId: r.id, roomName: r.name, surfaceLabel };
          }
          const def = STANDARD_ROOM_DEFAULTS[r.name?.toLowerCase()?.trim()];
          const resolvedLen = m.lengthRaw || (m.lengthFt != null ? m.lengthFt : '') || m.length || def?.length || '';
          const resolvedWid = m.widthRaw || (m.widthFt != null ? m.widthFt : '') || m.width || def?.width || '';
          return {
            ...m,
            roomId: r.id,
            roomName: r.name,
            surfaceLabel,
            lengthRaw: resolvedLen,
            widthRaw: resolvedWid,
          };
        });
      }

      const def = STANDARD_ROOM_DEFAULTS[r.name?.toLowerCase()?.trim()];
      const w = r.widthRaw || r.width || def?.width || '';
      const l = r.lengthRaw || r.length || def?.length || '';
      const area = Number(r.totalMeasuredArea || (w && l ? Number(w) * Number(l) : 0));

      return [
        {
          id: r.id,
          roomId: r.id,
          roomName: r.name,
          surfaceLabel: 'Floor',
          workTypeName: 'Floor',
          surfaceRole: 'FLOOR',
          outputUnit: 'SQ_FT',
          lengthRaw: l ? String(l) : '',
          widthRaw: w ? String(w) : '',
          netArea: area,
        },
      ];
    });

  // Group multiple rows of the same room + surface so Dimensions shows "dim1 + dim2 + ..."
  const groupedMap = new Map();
  for (const item of flatItems) {
    const groupKey = `${item.roomId || item.roomName}::${item.surfaceLabel}::${item.outputUnit || 'SQ_FT'}`;
    if (!groupedMap.has(groupKey)) {
      groupedMap.set(groupKey, {
        ...item,
        dimTokens: [],
        netArea: 0,
      });
    }
    const group = groupedMap.get(groupKey);
    const token = formatMeasurementDimensionsForExport(item);
    if (token && token !== '-') {
      group.dimTokens.push(token);
    }
    group.netArea += Number(item.netArea || 0);
  }

  return Array.from(groupedMap.values()).map((g) => ({
    ...g,
    combinedDimensions: g.dimTokens.length > 0 ? g.dimTokens.join(' + ') : '-',
  }));
}

function computeFloorAreaBreakdown(floorMeasurements = []) {
  let floorArea = 0;
  let wallArea = 0;
  let otherArea = 0;

  for (const m of floorMeasurements) {
    if (m.outputUnit && m.outputUnit !== 'SQ_FT') continue;
    const area = Number(m.netArea || 0);
    if (!Number.isFinite(area)) continue;
    if (m.surfaceRole === 'WALL' || m.workTypeCode === 'WALL_TILES' || m.surfaceLabel === 'Walls') {
      wallArea += area;
    } else if (
      m.surfaceRole === 'FLOOR' ||
      m.workTypeCode === 'FLOOR_TILES' ||
      m.surfaceLabel === 'Floor' ||
      (!m.surfaceRole && !m.workTypeCode)
    ) {
      floorArea += area;
    } else {
      otherArea += area;
    }
  }

  return {
    floorArea,
    wallArea,
    otherArea,
    subtotalArea: floorArea + wallArea + otherArea,
  };
}

function computeBuildingAreaSummary({ building, floors = [], totalArea = 0, staircase = null }) {
  let floorArea = 0;
  let wallArea = 0;
  let otherArea = 0;

  const perFloor = floors.map((floor) => {
    const measurements = resolveFloorMeasurementsForExport(floor);
    const breakdown = computeFloorAreaBreakdown(measurements);
    floorArea += breakdown.floorArea;
    wallArea += breakdown.wallArea;
    otherArea += breakdown.otherArea;
    return { floor, measurements, breakdown };
  });

  const stairSteps = staircase ? Number(staircase.treadCount ?? staircase.stepCount ?? staircase.tread_count ?? 0) : 0;
  const stairArea = stairSteps > 0 ? Number(staircase.totalAreaSqft || stairSteps * 5.25) : 0;

  if (perFloor.length === 0 && building) {
    floorArea = Number(building.floorTileArea || 0);
    wallArea = Number(building.wallTileArea || 0);
  }

  const computedTotal = floorArea + wallArea + otherArea + stairArea;
  const resolvedTotal = computedTotal > 0 ? computedTotal : Number(totalArea || building?.totalMeasuredArea || 0);

  return {
    perFloor,
    floorArea,
    wallArea,
    otherArea,
    stairSteps,
    stairArea,
    totalArea: resolvedTotal,
  };
}

export function generateMeasurementPdf({ building, floors = [], totalArea = 0, staircase = null }) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const summary = computeBuildingAreaSummary({ building, floors, totalArea, staircase });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;
  let y = 32;

  // Header Banner (Dark Emerald/Teal Theme)
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 75, 'F');

  // Accent Line
  doc.setFillColor(20, 184, 166); // teal-500
  doc.rect(0, 72, pageWidth, 3, 'F');

  doc.setTextColor(20, 184, 166);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('DM TILES', margin, 36);

  doc.setTextColor(148, 163, 184); // slate-400
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Measurement & Estimation Summary Sheet', margin, 52);

  const printDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.text(`Generated: ${printDate}`, pageWidth - margin, 46, { align: 'right' });

  // Building Information Card
  y = 90;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(1);
  doc.roundedRect(margin, y, contentWidth, 56, 4, 4, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(building?.name || 'Building Measurement', margin + 14, y + 20);

  if (building?.buildingCode) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(building.buildingCode, pageWidth - margin - 14, y + 20, { align: 'right' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  const customerText = building?.customerName ? `Customer: ${building.customerName}` : '';
  const phoneText = building?.customerPhone ? `Phone: ${building.customerPhone}` : '';
  const locText = building?.location ? `Location: ${building.location}` : '';
  doc.text([customerText, phoneText, locText].filter(Boolean).join('  |  '), margin + 14, y + 40);

  // 3-Column Area Summary Pills: Floor Area | Wall Area | Total Area
  y += 64;
  const gap = 10;
  const statW = (contentWidth - gap * 2) / 3;
  const statH = 44;

  const statCards = [
    { label: 'FLOOR AREA', value: `${summary.floorArea.toFixed(2)} sq ft`, primary: false },
    { label: 'WALL AREA', value: `${summary.wallArea.toFixed(2)} sq ft`, primary: false },
    { label: 'TOTAL AREA', value: `${summary.totalArea.toFixed(2)} sq ft`, primary: true },
  ];

  statCards.forEach((card, idx) => {
    const cx = margin + idx * (statW + gap);
    if (card.primary) {
      doc.setFillColor(20, 184, 166);
      doc.roundedRect(cx, y, statW, statH, 4, 4, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(card.label, cx + statW / 2, y + 15, { align: 'center' });
      doc.setFontSize(12);
      doc.text(card.value, cx + statW / 2, y + 33, { align: 'center' });
    } else {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.8);
      doc.roundedRect(cx, y, statW, statH, 4, 4, 'FD');
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(card.label, cx + statW / 2, y + 15, { align: 'center' });
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(12);
      doc.text(card.value, cx + statW / 2, y + 33, { align: 'center' });
    }
  });

  y += statH + 16;

  // Render Floors
  if (!floors || floors.length === 0) {
    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.text('No floors or measurements added yet.', margin, y + 20);
    return doc;
  }

  summary.perFloor.forEach(({ floor, measurements: floorMeasurements, breakdown }, fIdx) => {
    // Check if new page is needed for floor header
    if (y > pageHeight - 90) {
      doc.addPage();
      y = 40;
    }

    // Floor Header Banner
    doc.setFillColor(30, 41, 59); // slate-800
    doc.roundedRect(margin, y, contentWidth, 24, 3, 3, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`${floor.name || `Floor ${fIdx + 1}`}`, margin + 10, y + 16);

    const floorSubParts = [
      `Floor: ${breakdown.floorArea.toFixed(2)}`,
      `Wall: ${breakdown.wallArea.toFixed(2)}`,
      `Total: ${breakdown.subtotalArea.toFixed(2)} sq ft`,
    ];
    doc.setFontSize(8.5);
    doc.setTextColor(20, 184, 166);
    doc.text(floorSubParts.join('  |  '), pageWidth - margin - 10, y + 15.5, { align: 'right' });

    y += 28;

    if (floorMeasurements.length === 0) {
      doc.setTextColor(148, 163, 184);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.text(`No measurements recorded for ${floor.name}.`, margin + 10, y + 12);
      y += 22;
    } else {
      const descX = margin + 10;
      const dimsX = margin + 205;
      const maxDescWidth = 185;
      const maxDimsWidth = 225;

      // Table Header Row
      doc.setFillColor(241, 245, 249); // slate-100
      doc.rect(margin, y, contentWidth, 18, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Room & Surface', descX, y + 12);
      doc.text('Dimensions', dimsX, y + 12);
      doc.text('Area', pageWidth - margin - 10, y + 12, { align: 'right' });

      y += 20;

      floorMeasurements.forEach((m) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);

        const label = `${m.roomName} - ${m.surfaceLabel || getSurfaceLabelForExport(m, m.roomName)}`;
        const dims = formatMeasurementDimensionsForExport(m);
        const areaStr = `${Number(m.netArea || 0).toFixed(2)} ${getOutputUnitLabel(m.outputUnit)}`;

        const labelLines = doc.splitTextToSize(label, maxDescWidth);
        const dimLines = doc.splitTextToSize(dims, maxDimsWidth);
        const lineCount = Math.max(labelLines.length, dimLines.length);
        const rowHeight = Math.max(18, lineCount * 11 + 7);

        // Page break check
        if (y + rowHeight > pageHeight - 36) {
          doc.addPage();
          y = 40;
        }

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(labelLines, descX, y + 10);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(dimLines, dimsX, y + 10);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(areaStr, pageWidth - margin - 10, y + 10, { align: 'right' });

        y += rowHeight;
        // Subtle divider
        doc.setDrawColor(241, 245, 249);
        doc.line(margin, y, pageWidth - margin, y);
      });

      y += 8;
    }

    y += 10;
  });

  // Building Staircase Section (One same staircase for all floors)
  if (summary.stairSteps > 0) {
    if (y > pageHeight - 90) {
      doc.addPage();
      y = 40;
    }

    doc.setFillColor(30, 41, 59); // slate-800
    doc.roundedRect(margin, y, contentWidth, 24, 3, 3, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('STAIRCASE (All Floors)', margin + 10, y + 16);

    doc.setTextColor(20, 184, 166);
    doc.text(`${summary.stairSteps} Steps`, pageWidth - margin - 10, y + 16, { align: 'right' });

    y += 28;

    // Table Header Row
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 18, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Item Description', margin + 10, y + 12);
    doc.text('Step Count', margin + 205, y + 12);
    doc.text('Area', pageWidth - margin - 10, y + 12, { align: 'right' });

    y += 20;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(staircase?.name || 'Main Staircase', margin + 10, y + 10);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`${summary.stairSteps} steps`, margin + 205, y + 10);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${summary.stairArea.toFixed(2)} sq ft`, pageWidth - margin - 10, y + 10, { align: 'right' });

    y += 26;
  }

  // Final Grand Summary Box at bottom
  if (y > pageHeight - 95) {
    doc.addPage();
    y = 40;
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(1);
  doc.roundedRect(margin, y, contentWidth, 56, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('GRAND SUMMARY', margin + 12, y + 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const bottomBreakdown = [
    `Floor Area: ${summary.floorArea.toFixed(2)} sq ft`,
    `Wall Area: ${summary.wallArea.toFixed(2)} sq ft`,
    ...(summary.otherArea > 0 ? [`Other: ${summary.otherArea.toFixed(2)} sq ft`] : []),
    ...(summary.stairArea > 0 ? [`Staircase: ${summary.stairArea.toFixed(2)} sq ft`] : []),
  ];
  doc.text(bottomBreakdown.join('   |   '), margin + 12, y + 38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(13, 148, 136);
  doc.text(`Total: ${summary.totalArea.toFixed(2)} sq ft`, pageWidth - margin - 12, y + 38, { align: 'right' });

  // Footer on each page
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `DM Tiles Management • Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 16,
      { align: 'center' }
    );
  }

  return doc;
}

export async function shareMeasurementsOnWhatsApp({ building, floors = [], totalArea = 0, staircase = null, showToast }) {
  const summary = computeBuildingAreaSummary({ building, floors, totalArea, staircase });

  // 1. Build formatted text summary
  let text = `*DM TILES - MEASUREMENT SUMMARY*\n`;
  text += `Building: *${building?.name || 'Building'}*`;
  if (building?.buildingCode) text += ` (${building.buildingCode})`;
  text += `\n`;
  if (building?.customerName) {
    text += `Customer: ${building.customerName}${building.customerPhone ? ` (${building.customerPhone})` : ''}\n`;
  }
  if (building?.location) text += `Location: ${building.location}\n`;
  text += `---------------------------------\n`;

  summary.perFloor.forEach(({ floor, measurements, breakdown }) => {
    text += `\n*${(floor.name || 'Floor').toUpperCase()}*\n`;

    if (measurements.length === 0) {
      text += `  (No measurements yet)\n`;
    } else {
      measurements.forEach((m) => {
        const label = `${m.roomName} - ${m.surfaceLabel || getSurfaceLabelForExport(m, m.roomName)}`;
        const dims = formatMeasurementDimensionsForExport(m);
        const areaStr = `${Number(m.netArea || 0).toFixed(2)} ${getOutputUnitLabel(m.outputUnit)}`;
        text += `• ${label}: ${dims} = *${areaStr}*\n`;
      });
    }
    text += `Floor: *${breakdown.floorArea.toFixed(2)} sq ft* | Wall: *${breakdown.wallArea.toFixed(2)} sq ft* | Subtotal: *${breakdown.subtotalArea.toFixed(2)} sq ft*\n`;
  });

  if (summary.stairSteps > 0) {
    text += `\n*STAIRCASE (All Floors)*\n`;
    text += `• ${staircase?.name || 'Main Staircase'}: ${summary.stairSteps} steps = *${summary.stairArea.toFixed(2)} sq ft*\n`;
  }

  text += `---------------------------------\n`;
  text += `Floor Area: *${summary.floorArea.toFixed(2)} SQ FT*\n`;
  text += `Wall Area: *${summary.wallArea.toFixed(2)} SQ FT*\n`;
  text += `*TOTAL MEASURED: ${summary.totalArea.toFixed(2)} SQ FT*\n`;

  // 2. Generate PDF document
  const doc = generateMeasurementPdf({ building, floors, totalArea, staircase });
  const rawName = (building?.name || 'Building').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${rawName}_Measurements.pdf`;

  // 3. Web Share API (native mobile share sheet directly shares PDF to WhatsApp!)
  const pdfBlob = doc.output('blob');
  const pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });

  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
    try {
      await navigator.share({
        title: `${building?.name || 'Building'} - Measurements`,
        text: text,
        files: [pdfFile],
      });
      if (showToast) {
        showToast('Measurement PDF ready to share!', 'success');
      }
      return;
    } catch (shareErr) {
      if (shareErr.name === 'AbortError') {
        return; // User canceled the picker
      }
      console.warn('Web Share failed, using direct WhatsApp link fallback:', shareErr);
    }
  }

  // 4. Fallback (Desktop / non-file Web Share):
  // Download the PDF automatically
  doc.save(filename);
  if (showToast) {
    showToast('PDF downloaded! Opening WhatsApp...', 'info');
  }

  // Open WhatsApp with text
  const phoneDigits = building?.customerPhone ? building.customerPhone.replace(/[^0-9]/g, '') : '';
  const waUrl = phoneDigits
    ? `https://api.whatsapp.com/send?phone=${phoneDigits}&text=${encodeURIComponent(text + '\n\n(PDF summary sheet downloaded to attach)')}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(text + '\n\n(PDF summary sheet downloaded to attach)')}`;

  window.open(waUrl, '_blank');
}
