import { useEffect, useLayoutEffect, useRef } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { calculateMeasurementPreview } from '../../utils/measurementCalculator.js';

let rowKeySeq = 1;
export function createDimensionRow(overrides = {}) {
  return {
    key: overrides.key || `dim-row-${Date.now()}-${rowKeySeq++}`,
    id: overrides.id ?? null,
    mode: overrides.mode || 'DIMENSIONS',
    width: overrides.width !== undefined ? String(overrides.width) : '',
    length: overrides.length !== undefined ? String(overrides.length) : '',
    area: overrides.area !== undefined ? String(overrides.area) : '',
  };
}

export function stepNumberString(val, delta, minVal = 0.5) {
  const num = parseFloat(val);
  const base = Number.isFinite(num) ? num : 0;
  const next = Math.max(minVal, Math.round((base + delta) * 100) / 100);
  return String(next);
}

export function calculateRowArea(row) {
  if (!row) return 0;
  if (row.mode === 'AREA') {
    const val = Number(row.area);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
  }
  if (!String(row.length || '').trim() || !String(row.width || '').trim()) return 0;
  const res = calculateMeasurementPreview({
    inputMethod: 'DIMENSIONS',
    dimensionUnit: 'DECIMAL_FEET',
    outputUnit: 'SQ_FT',
    lengthRaw: row.length,
    widthRaw: row.width,
    quantity: 1,
    segments: [],
    deductions: [],
  });
  return res && !res.error && res.netArea ? Math.round(res.netArea * 100) / 100 : 0;
}

export function calculateRowsTotalArea(rows = []) {
  const sum = rows.reduce((acc, r) => acc + calculateRowArea(r), 0);
  return Math.round(sum);
}

export function getRowsAreaBreakdown(rows = []) {
  const rowAreas = rows
    .map((r) => calculateRowArea(r))
    .filter((a) => a > 0)
    .map((a) => Math.round(a * 100) / 100);
  const total = Math.round(rowAreas.reduce((acc, a) => acc + a, 0));
  return {
    rowAreas,
    total,
    displayText:
      rowAreas.length > 1
        ? `${rowAreas.join(' + ')} = ${total} sq ft`
        : `${total} sq ft`,
  };
}

const SLIDE_STYLE = {
  flex: '0 0 100%',
  width: '100%',
  minWidth: '100%',
  scrollSnapAlign: 'start',
  scrollSnapStop: 'always',
  boxSizing: 'border-box',
};

const CARD_STYLE = {
  background: 'rgba(15, 23, 42, 0.75)',
  border: '1px solid var(--border-color)',
  borderRadius: 'var(--radius-md)',
  padding: '0.55rem 0.6rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.45rem',
};

function StepperButton({ onClick, variant = 'minus', title, disabled = false, tabIndex }) {
  const isPlus = variant === 'plus';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      tabIndex={tabIndex}
      style={{
        width: 34,
        height: 34,
        borderRadius: 'var(--radius-sm)',
        background: isPlus ? 'var(--primary)' : 'rgba(51, 65, 85, 0.75)',
        border: isPlus ? '1px solid var(--primary)' : '1px solid rgba(255, 255, 255, 0.12)',
        color: isPlus ? '#042f2e' : '#ffffff',
        fontWeight: isPlus ? 800 : 500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        flexShrink: 0,
      }}
      title={title}
    >
      {isPlus ? <Plus size={14} /> : <Minus size={14} />}
    </button>
  );
}

function DimensionsSlide({ row, onUpdate, isClone = false }) {
  const tabIndex = isClone ? -1 : undefined;
  return (
    <div style={SLIDE_STYLE} aria-hidden={isClone || undefined}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '0.65rem',
        }}
      >
        {/* Width Stepper Card */}
        <div style={CARD_STYLE}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Width
            </span>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>±0.5 ft</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <StepperButton
              variant="minus"
              tabIndex={tabIndex}
              onClick={() => onUpdate({ width: stepNumberString(row.width, -0.5, 0.5) })}
              title="Decrease width by 0.5 ft"
            />
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
              <input
                type="text"
                inputMode="decimal"
                tabIndex={tabIndex}
                value={row.width}
                onChange={(e) => onUpdate({ width: e.target.value })}
                placeholder="0"
                style={{
                  width: '100%',
                  height: 34,
                  background: 'rgba(15, 23, 42, 0.95)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  textAlign: 'center',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.92rem',
                  padding: '0 1.2rem 0 0.4rem',
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  right: '0.35rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: '0.68rem',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              >
                ft
              </span>
            </div>
            <StepperButton
              variant="plus"
              tabIndex={tabIndex}
              onClick={() => onUpdate({ width: stepNumberString(row.width, 0.5, 0.5) })}
              title="Increase width by 0.5 ft"
            />
          </div>
        </div>

        {/* Length Stepper Card */}
        <div style={CARD_STYLE}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Length
            </span>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>±0.5 ft</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <StepperButton
              variant="minus"
              tabIndex={tabIndex}
              onClick={() => onUpdate({ length: stepNumberString(row.length, -0.5, 0.5) })}
              title="Decrease length by 0.5 ft"
            />
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
              <input
                type="text"
                inputMode="decimal"
                tabIndex={tabIndex}
                value={row.length}
                onChange={(e) => onUpdate({ length: e.target.value })}
                placeholder="0"
                style={{
                  width: '100%',
                  height: 34,
                  background: 'rgba(15, 23, 42, 0.95)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  textAlign: 'center',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.92rem',
                  padding: '0 1.2rem 0 0.4rem',
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  right: '0.35rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: '0.68rem',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              >
                ft
              </span>
            </div>
            <StepperButton
              variant="plus"
              tabIndex={tabIndex}
              onClick={() => onUpdate({ length: stepNumberString(row.length, 0.5, 0.5) })}
              title="Increase length by 0.5 ft"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function AreaSlide({ row, onUpdate, isClone = false }) {
  const tabIndex = isClone ? -1 : undefined;
  return (
    <div style={SLIDE_STYLE} aria-hidden={isClone || undefined}>
      <div style={CARD_STYLE}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Area
          </span>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>±1 sq ft</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <StepperButton
            variant="minus"
            tabIndex={tabIndex}
            onClick={() => onUpdate({ area: stepNumberString(row.area, -1, 1) })}
            title="Decrease area by 1 sq ft"
          />
          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <input
              type="text"
              inputMode="decimal"
              tabIndex={tabIndex}
              value={row.area}
              onChange={(e) => onUpdate({ area: e.target.value })}
              placeholder="0"
              style={{
                width: '100%',
                height: 34,
                background: 'rgba(15, 23, 42, 0.95)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                textAlign: 'center',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.92rem',
                padding: '0 2.4rem 0 0.5rem',
              }}
            />
            <span
              style={{
                position: 'absolute',
                right: '0.5rem',
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: '0.68rem',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            >
              sq ft
            </span>
          </div>
          <StepperButton
            variant="plus"
            tabIndex={tabIndex}
            onClick={() => onUpdate({ area: stepNumberString(row.area, 1, 1) })}
            title="Increase area by 1 sq ft"
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Infinite horizontal scroll box per row:
 * Slides: [0: Area (clone), 1: Width & Length (real), 2: Area (real), 3: Width & Length (clone)]
 * Scrolling left or right from either slide wraps seamlessly to the other option.
 */
function DimensionRowCarousel({ row, rowIndex, totalRows, onUpdate, onRemove }) {
  const scrollerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const isRepositioningRef = useRef(false);
  const dragStateRef = useRef({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const modeRef = useRef(row.mode);
  modeRef.current = row.mode;

  const jumpToRealIndex = (targetIdx) => {
    const el = scrollerRef.current;
    if (!el || !el.clientWidth) return;
    isRepositioningRef.current = true;
    el.scrollLeft = targetIdx * el.clientWidth;
    requestAnimationFrame(() => {
      isRepositioningRef.current = false;
    });
  };

  useLayoutEffect(() => {
    const targetIdx = row.mode === 'AREA' ? 2 : 1;
    jumpToRealIndex(targetIdx);
  }, [row.key]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const realIdx = row.mode === 'AREA' ? 2 : 1;
    if (el.clientWidth > 0) {
      const currentIdx = Math.round(el.scrollLeft / el.clientWidth);
      if (currentIdx !== realIdx) {
        el.scrollTo({ left: realIdx * el.clientWidth, behavior: 'smooth' });
      }
    }
  }, [row.mode]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth) return;
      const targetIdx = modeRef.current === 'AREA' ? 2 : 1;
      const expected = targetIdx * el.clientWidth;
      if (Math.abs(el.scrollLeft - expected) > 2) {
        jumpToRealIndex(targetIdx);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  const handleScrollSettled = () => {
    const el = scrollerRef.current;
    if (!el || !el.clientWidth || isRepositioningRef.current) return;

    const w = el.clientWidth;
    const idx = Math.round(el.scrollLeft / w);

    if (idx === 0) {
      jumpToRealIndex(2);
      if (modeRef.current !== 'AREA') onUpdate({ mode: 'AREA' });
    } else if (idx === 3) {
      jumpToRealIndex(1);
      if (modeRef.current !== 'DIMENSIONS') onUpdate({ mode: 'DIMENSIONS' });
    } else if (idx === 1) {
      if (modeRef.current !== 'DIMENSIONS') onUpdate({ mode: 'DIMENSIONS' });
    } else if (idx === 2) {
      if (modeRef.current !== 'AREA') onUpdate({ mode: 'AREA' });
    }
  };

  const handleScroll = () => {
    if (isRepositioningRef.current) return;
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(handleScrollSettled, 95);
  };

  const handlePointerDown = (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.target instanceof HTMLElement && e.target.closest('button, input')) return;
    const el = scrollerRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const el = scrollerRef.current;
    if (!el) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 4) {
      drag.moved = true;
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    drag.active = false;
    const el = scrollerRef.current;
    if (!el || !el.clientWidth || !drag.moved) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
  };

  const scrollToMode = (targetMode) => {
    const el = scrollerRef.current;
    if (!el || !el.clientWidth) {
      onUpdate({ mode: targetMode });
      return;
    }
    const targetIdx = targetMode === 'AREA' ? 2 : 1;
    el.scrollTo({ left: targetIdx * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      {/* Row header when multiple rows or subtle mode switch */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.7rem',
          color: 'var(--text-muted)',
          padding: '0 0.1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {totalRows > 1 && (
            <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
              Row {rowIndex + 1}
            </span>
          )}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <button
              type="button"
              onClick={() => scrollToMode('DIMENSIONS')}
              style={{
                background: 'none',
                border: 'none',
                padding: '0.1rem 0.25rem',
                cursor: 'pointer',
                fontSize: '0.68rem',
                fontWeight: row.mode === 'DIMENSIONS' ? 700 : 500,
                color: row.mode === 'DIMENSIONS' ? 'var(--primary)' : 'var(--text-muted)',
              }}
            >
              Width × Length
            </button>
            <span style={{ opacity: 0.45 }}>⇄</span>
            <button
              type="button"
              onClick={() => scrollToMode('AREA')}
              style={{
                background: 'none',
                border: 'none',
                padding: '0.1rem 0.25rem',
                cursor: 'pointer',
                fontSize: '0.68rem',
                fontWeight: row.mode === 'AREA' ? 700 : 500,
                color: row.mode === 'AREA' ? 'var(--primary)' : 'var(--text-muted)',
              }}
            >
              Area
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <span style={{ fontSize: '0.66rem', opacity: 0.7 }}>Swipe / Scroll ⇄</span>
          {totalRows > 1 && onRemove && (
            <button
              type="button"
              onClick={onRemove}
              style={{
                background: 'none',
                border: 'none',
                padding: '0.12rem 0.2rem',
                cursor: 'pointer',
                color: '#f87171',
                display: 'inline-flex',
                alignItems: 'center',
              }}
              title={`Remove Row ${rowIndex + 1}`}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Infinite Scroll Snap Box */}
      <div
        ref={scrollerRef}
        className="no-scrollbar"
        onScroll={handleScroll}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          display: 'flex',
          overflowX: 'auto',
          scrollSnapType: 'x mandatory',
          scrollBehavior: 'auto',
          WebkitOverflowScrolling: 'touch',
          width: '100%',
          cursor: 'grab',
        }}
      >
        <AreaSlide row={row} onUpdate={onUpdate} isClone />
        <DimensionsSlide row={row} onUpdate={onUpdate} />
        <AreaSlide row={row} onUpdate={onUpdate} />
        <DimensionsSlide row={row} onUpdate={onUpdate} isClone />
      </div>
    </div>
  );
}

export default function RoomDimensionRowsInput({ rows, onChange }) {
  const handleUpdateRow = (index, patch) => {
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const handleAddRow = () => {
    onChange([...rows, createDimensionRow()]);
  };

  const handleRemoveRow = (index) => {
    if (rows.length <= 1) return;
    onChange(rows.filter((_, i) => i !== index));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '0.85rem' }}>
      {rows.map((row, idx) => (
        <DimensionRowCarousel
          key={row.key}
          row={row}
          rowIndex={idx}
          totalRows={rows.length}
          onUpdate={(patch) => handleUpdateRow(idx, patch)}
          onRemove={() => handleRemoveRow(idx)}
        />
      ))}

      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={handleAddRow}
        style={{
          alignSelf: 'flex-start',
          fontSize: '0.75rem',
          minHeight: 28,
          padding: '0.25rem 0.65rem',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.3rem',
          borderStyle: 'dashed',
        }}
      >
        <Plus size={13} /> Add Row
      </button>
    </div>
  );
}
