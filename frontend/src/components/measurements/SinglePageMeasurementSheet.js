import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Edit2,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Layers,
  Ruler,
} from 'lucide-react';
import { buildingService } from '../../services/buildingService.js';
import { floorService } from '../../services/floorService.js';
import { roomService } from '../../services/roomService.js';
import { measurementService } from '../../services/measurementService.js';
import { staircaseService } from '../../services/staircaseService.js';
import { useUI } from '../../context/UIContext.js';
import { formatArea } from '../../utils/formatters.js';
import { shareMeasurementsOnWhatsApp } from '../../utils/measurementPdfExport.js';
import Modal from '../common/Modal.js';
import MeasurementFormModal from './MeasurementFormModal.js';
import StaircaseFormModal from './StaircaseFormModal.js';
import RoomDimensionRowsInput, {
  createDimensionRow,
  getRowsAreaBreakdown,
} from './RoomDimensionRowsInput.js';
import ConfirmationDialog from '../common/ConfirmationDialog.js';
import LoadingSkeleton from '../common/LoadingSkeleton.js';

const QUICK_WORK_CODES = [
  'FLOOR_TILES',
  'WALL_TILES',
  'PARKING_TILES',
  'KITCHEN_GRANITE_PLATFORM',
  'SKIRTING',
  'GRANITE_STAIRCASE',
];

const STANDARD_ROOM_PRESETS = [
  'Hall',
  'Master Bedroom',
  'Master Bathroom',
  'Children Bedroom',
  'Children Bathroom',
  'Kitchen',
  'Parking',
  'Balcony',
  'Elevation',
  'Pooja Room',
  'Dining',
  'Outside Bathroom',
  'Terrace',
];

const ROOM_PRESETS = STANDARD_ROOM_PRESETS;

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

const FLOOR_PRESETS = ['Ground Floor', '1st Floor', '2nd Floor', '3rd Floor', 'Terrace'];

function getOutputUnitLabel(unit) {
  if (unit === 'SQ_FT') return 'sq ft';
  if (unit === 'RUNNING_FT') return 'rft';
  if (unit === 'PIECES') return 'pcs';
  return 'fixed';
}

function resolveWorkType(surfaceKey, workTypes = []) {
  if (surfaceKey === 'FLOOR_TILES') {
    return (
      workTypes.find((w) => w.code === 'FLOOR_TILES') ||
      workTypes.find((w) => w.name?.toLowerCase()?.includes('floor')) ||
      workTypes[0]
    );
  }
  if (surfaceKey === 'WALL_TILES') {
    return (
      workTypes.find((w) => w.code === 'WALL_TILES') ||
      workTypes.find((w) => w.name?.toLowerCase()?.includes('wall')) ||
      workTypes[0]
    );
  }
  return (
    workTypes.find((w) => w.code === 'CUSTOM_WORK') ||
    workTypes.find((w) => w.name?.toLowerCase()?.includes('custom')) ||
    workTypes.find((w) => w.code === 'OTHER') ||
    workTypes[0]
  );
}

function formatDimensionDisplay(val) {
  if (!val && val !== 0) return '—';
  const str = String(val).trim();
  if (str.includes("'") || str.includes('"')) return str;
  const num = Number(str);
  if (!isNaN(num) && num > 0) {
    const feet = Math.floor(num);
    const inches = Math.round((num - feet) * 12);
    if (inches === 12) return `${feet + 1}' 0"`;
    return `${feet}' ${inches}"`;
  }
  return str || '—';
}

function measurementsToRows(measList = [], fallbackWidth = '', fallbackLength = '') {
  if (!measList || measList.length === 0) {
    return [
      createDimensionRow({
        mode: 'DIMENSIONS',
        width: fallbackWidth ? String(fallbackWidth) : '',
        length: fallbackLength ? String(fallbackLength) : '',
        area: '',
      }),
    ];
  }
  return measList.map((m) => {
    const isDirectArea =
      m.inputMethod === 'DIRECT_AREA' ||
      (!m.widthRaw &&
        !m.heightRaw &&
        !m.widthFt &&
        !m.heightFt &&
        !m.lengthRaw &&
        !m.lengthFt &&
        Number(m.directArea || m.netArea || 0) > 0);
    if (isDirectArea) {
      return createDimensionRow({
        key: m.id,
        id: m.id,
        mode: 'AREA',
        area: String(m.directArea ?? m.netArea ?? ''),
      });
    }
    return createDimensionRow({
      key: m.id,
      id: m.id,
      mode: 'DIMENSIONS',
      width: String(m.widthRaw || m.heightRaw || m.widthFt || m.heightFt || ''),
      length: String(m.lengthRaw || m.lengthFt || ''),
    });
  });
}

function buildMeasurementPayloadsFromRows({ rows, roomName, surfaceKey, customName, availableWorkTypes }) {
  const wt = resolveWorkType(surfaceKey, availableWorkTypes);
  const role = surfaceKey === 'WALL_TILES' ? 'WALL' : surfaceKey === 'CUSTOM' ? 'OTHER' : 'FLOOR';
  const surfaceLabel =
    surfaceKey === 'CUSTOM' && customName.trim()
      ? customName.trim()
      : surfaceKey === 'WALL_TILES'
        ? 'Walls'
        : surfaceKey === 'CUSTOM'
          ? 'Custom Work'
          : 'Floor';

  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.mode === 'AREA') {
      const rawArea = String(row.area || '').trim();
      if (!rawArea) continue;
      const numArea = Number(rawArea);
      if (!Number.isFinite(numArea) || numArea <= 0) {
        return { error: `Please enter a valid positive area for Row ${i + 1}.`, items: [] };
      }
      items.push({ rowId: row.id || null, mode: 'AREA', directArea: numArea });
    } else {
      const w = String(row.width || '').trim();
      const l = String(row.length || '').trim();
      if (!w && !l) continue;
      if (!w || !l) {
        return { error: `Please enter both width and length for Row ${i + 1}.`, items: [] };
      }
      items.push({ rowId: row.id || null, mode: 'DIMENSIONS', widthRaw: w, lengthRaw: l });
    }
  }

  return {
    error: null,
    items: items.map((entry, idx) => {
      const suffix = items.length > 1 ? ` #${idx + 1}` : '';
      const base = {
        workTypeId: wt?.id,
        name: `${roomName.trim()} ${surfaceLabel}${suffix}`,
        outputUnit: wt?.defaultUnit || 'SQ_FT',
        surfaceRole: role,
        heightRaw: null,
        quantity: 1,
        segments: [],
        deductions: [],
      };
      if (entry.mode === 'AREA') {
        return {
          rowId: entry.rowId,
          payload: {
            ...base,
            inputMethod: 'DIRECT_AREA',
            dimensionUnit: 'NA',
            lengthRaw: null,
            widthRaw: null,
            directArea: entry.directArea,
          },
        };
      }
      return {
        rowId: entry.rowId,
        payload: {
          ...base,
          inputMethod: 'DIMENSIONS',
          dimensionUnit: 'DECIMAL_FEET',
          lengthRaw: entry.lengthRaw,
          widthRaw: entry.widthRaw,
          directArea: null,
        },
      };
    }),
  };
}

function getRoomDisplayData(room) {
  if (!room) {
    return {
      hasFloor: false,
      hasWall: false,
      hasStaircase: false,
      floorMeas: null,
      wallMeas: null,
      widthRaw: '',
      lengthRaw: '',
      widthFormatted: '-',
      lengthFormatted: '-',
      floorWidthFormatted: '',
      floorLengthFormatted: '',
      wallWidthFormatted: '',
      wallLengthFormatted: '',
      area: 0,
      totalArea: 0,
    };
  }
  const meas = room.measurements || [];
  const floorMeasList = meas.filter((m) => m.surfaceRole === 'FLOOR' || m.workTypeCode === 'FLOOR_TILES');
  const wallMeasList = meas.filter((m) => m.surfaceRole === 'WALL' || m.workTypeCode === 'WALL_TILES');
  const stairMeasList = meas.filter(
    (m) => m.surfaceRole === 'STAIRCASE' || m.workTypeCode === 'GRANITE_STAIRCASE' || m.isStaircase
  );
  const otherMeasList = meas.filter(
    (m) =>
      m.surfaceRole !== 'FLOOR' &&
      m.surfaceRole !== 'WALL' &&
      m.surfaceRole !== 'STAIRCASE' &&
      m.workTypeCode !== 'FLOOR_TILES' &&
      m.workTypeCode !== 'WALL_TILES' &&
      m.workTypeCode !== 'GRANITE_STAIRCASE' &&
      !m.isStaircase
  );

  const floorMeas = floorMeasList[0] || null;
  const wallMeas = wallMeasList[0] || null;
  const stairMeas = stairMeasList[0] || null;
  const isStaircaseRoom = Boolean(stairMeas) || room.name?.toLowerCase().includes('stair');
  const defaults = STANDARD_ROOM_DEFAULTS[room.name?.toLowerCase()?.trim()] || null;

  let fallbackWidth = floorMeas?.widthRaw || floorMeas?.heightRaw || floorMeas?.widthFt || floorMeas?.heightFt;
  let fallbackLength = floorMeas?.lengthRaw || floorMeas?.lengthFt;
  if (!fallbackWidth && defaults?.width) fallbackWidth = defaults.width;
  if (!fallbackLength && defaults?.length) fallbackLength = defaults.length;
  if (!fallbackWidth && isStaircaseRoom) fallbackWidth = '3.5';
  if (!fallbackLength && isStaircaseRoom) fallbackLength = '10';

  const floorWidth = floorMeas?.widthRaw || floorMeas?.heightRaw || floorMeas?.widthFt || (floorMeas ? '' : fallbackWidth);
  const floorLength = floorMeas?.lengthRaw || floorMeas?.lengthFt || (floorMeas ? '' : fallbackLength);

  const wallWidth = wallMeas?.widthRaw || wallMeas?.heightRaw || wallMeas?.widthFt || '';
  const wallLength = wallMeas?.lengthRaw || wallMeas?.lengthFt || '';

  const stairWidth = stairMeas?.widthRaw || (isStaircaseRoom ? fallbackWidth : '');
  const stairLength = stairMeas?.lengthRaw || (isStaircaseRoom ? fallbackLength : '');

  const floorArea =
    floorMeasList.reduce((acc, m) => acc + Number(m.netArea || 0), 0) || Number(room.floorTileArea || 0);
  const wallArea =
    wallMeasList.reduce((acc, m) => acc + Number(m.netArea || 0), 0) || Number(room.wallTileArea || 0);
  const stairArea =
    stairMeasList.reduce((acc, m) => acc + Number(m.netArea || 0), 0) || Number(room.staircaseArea || 0);
  const otherArea = otherMeasList.reduce((acc, m) => acc + Number(m.netArea || 0), 0);

  let totalArea = Math.round(floorArea + wallArea + stairArea + otherArea || Number(room.totalMeasuredArea || 0));
  if (totalArea <= 0 && isStaircaseRoom && stairWidth && stairLength) {
    totalArea = Math.round(Number(stairWidth) * Number(stairLength) * 1.5);
  } else if (totalArea <= 0 && fallbackWidth && fallbackLength && !isNaN(Number(fallbackWidth)) && !isNaN(Number(fallbackLength))) {
    totalArea = Math.round(Number(fallbackWidth) * Number(fallbackLength));
  } else if (totalArea <= 0 && (floorMeas?.netArea || wallMeas?.netArea || stairMeas?.netArea)) {
    totalArea = Math.round(Number(floorMeas?.netArea || wallMeas?.netArea || stairMeas?.netArea || 0));
  }

  const hasFloor = Boolean(floorMeas) || (!wallMeas && otherMeasList.length === 0 && !isStaircaseRoom && Boolean(fallbackWidth && fallbackLength));
  const hasWall = Boolean(wallMeas);
  const hasStair = isStaircaseRoom;

  return {
    hasFloor,
    hasWall,
    hasStair,
    floorWidthFormatted: formatDimensionDisplay(floorWidth),
    floorLengthFormatted: formatDimensionDisplay(floorLength),
    wallWidthFormatted: formatDimensionDisplay(wallWidth),
    wallLengthFormatted: formatDimensionDisplay(wallLength),
    stairWidthFormatted: formatDimensionDisplay(stairWidth),
    stairLengthFormatted: String(stairLength),
    widthFormatted: formatDimensionDisplay(fallbackWidth),
    lengthFormatted: formatDimensionDisplay(fallbackLength),
    widthRaw: fallbackWidth ? String(fallbackWidth) : '',
    lengthRaw: fallbackLength ? String(fallbackLength) : '',
    area: totalArea,
    totalArea,
    floorArea: Math.round(floorArea),
    wallArea: Math.round(wallArea),
    stairArea: Math.round(stairArea),
    otherArea: Math.round(otherArea),
    measurementCount: meas.length,
    meas,
    floorMeas,
    wallMeas,
    stairMeas,
    floorMeasList,
    wallMeasList,
    stairMeasList,
    otherMeasList,
  };
}

export default function SinglePageMeasurementSheet({ buildingId, building, workTypes = [] }) {
  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active Floor Selection
  const [activeFloorId, setActiveFloorId] = useState('');

  // Modals & Dialogs
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [isSharingPdf, setIsSharingPdf] = useState(false);
  const [staircaseOpen, setStaircaseOpen] = useState(false);
  const [editingStaircase, setEditingStaircase] = useState(null);
  const [deletingStaircase, setDeletingStaircase] = useState(null);
  const [customFloorModalOpen, setCustomFloorModalOpen] = useState(false);
  const [newFloorName, setNewFloorName] = useState('');

  // Add Room Modal State
  const [customRoomFloorId, setCustomRoomFloorId] = useState(null);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomRows, setNewRoomRows] = useState(() => [createDimensionRow()]);
  const [newRoomSurface, setNewRoomSurface] = useState('FLOOR_TILES');
  const [newRoomCustomName, setNewRoomCustomName] = useState('');
  const [newRoomError, setNewRoomError] = useState('');
  const [isAddingRoom, setIsAddingRoom] = useState(false);

  const [deletingFloor, setDeletingFloor] = useState(null);
  const [deletingRoom, setDeletingRoom] = useState(null);
  const [editingMeasurement, setEditingMeasurement] = useState(null);
  const [deletingMeasurement, setDeletingMeasurement] = useState(null);

  // Selected Room for Adjusting Dimensions Modal
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [editRoomName, setEditRoomName] = useState('');
  const [editRows, setEditRows] = useState(() => [createDimensionRow()]);
  const [editSurface, setEditSurface] = useState('FLOOR_TILES');
  const [editCustomName, setEditCustomName] = useState('');
  const [editError, setEditError] = useState('');
  const [isSavingRoom, setIsSavingRoom] = useState(false);

  // Fetch full building tree (floors -> rooms -> measurements)
  const treeQuery = useQuery({
    queryKey: ['building-tree', buildingId],
    queryFn: () => buildingService.getTree(buildingId),
  });

  // Dedicated Staircases Query (Staircases are stored and tracked separately from rooms)
  const staircasesQuery = useQuery({
    queryKey: ['building-staircases', buildingId],
    queryFn: () => staircaseService.listByBuilding(buildingId),
    enabled: Boolean(buildingId),
  });

  const tree = treeQuery.data || { building: null, floors: [] };
  const floors = tree.floors || [];
  const allStaircases = staircasesQuery.data || [];

  // Sync active floor selection
  useEffect(() => {
    if (floors.length === 0) {
      setActiveFloorId('');
      return;
    }
    if (!activeFloorId || !floors.some((f) => f.id === activeFloorId)) {
      setActiveFloorId(floors[0].id);
    }
  }, [floors, activeFloorId]);

  const activeFloor = useMemo(() => {
    return floors.find((f) => f.id === activeFloorId) || floors[0] || null;
  }, [floors, activeFloorId]);

  // Actual rooms ONLY (excludes staircases so they are not mixed into rooms)
  const activeFloorRooms = useMemo(() => {
    return (activeFloor?.rooms || []).filter(
      (r) => !r.name?.toLowerCase().includes('stair')
    );
  }, [activeFloor]);

  // Single staircase for the entire building (shared across all floors)
  const buildingStaircase = useMemo(() => {
    return allStaircases.length > 0 ? allStaircases[0] : null;
  }, [allStaircases]);

  const buildingStaircaseSteps = useMemo(() => {
    if (!buildingStaircase) return 0;
    return Number(buildingStaircase.treadCount || buildingStaircase.stepCount || 0);
  }, [buildingStaircase]);

  const buildingStaircaseArea = useMemo(() => {
    if (!buildingStaircase) return 0;
    const steps = buildingStaircase.treadCount || buildingStaircase.stepCount || 10;
    return Math.round(Number(buildingStaircase.totalAreaSqft || steps * 5.25));
  }, [buildingStaircase]);

  // Total area for rooms only
  const activeFloorRoomsArea = useMemo(() => {
    return activeFloorRooms.reduce((acc, r) => {
      const { area } = getRoomDisplayData(r);
      return acc + area;
    }, 0);
  }, [activeFloorRooms]);

  // Total area for active floor overview (Rooms only)
  const activeFloorTotalArea = useMemo(() => {
    return activeFloorRoomsArea;
  }, [activeFloorRoomsArea]);

  // Total building measured area (Floors + Single Building Staircase)
  const totalBuildingMeasuredArea = useMemo(() => {
    const floorsArea = floors.reduce(
      (acc, f) => acc + Number(f.totalMeasuredArea || 0),
      0
    );
    return Math.round(floorsArea + buildingStaircaseArea);
  }, [floors, buildingStaircaseArea]);

  // Invalidate queries helper (awaits refetches so loading indicators stay active until UI is updated)
  const invalidateAll = async () => {
    queryClient.invalidateQueries({ queryKey: ['building-summary', buildingId] });
    queryClient.invalidateQueries({ queryKey: ['building-staircases', buildingId] });
    queryClient.invalidateQueries({ queryKey: ['buildings'] });
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ['building-tree', buildingId] }),
        queryClient.refetchQueries({ queryKey: ['building', buildingId] }),
      ]);
    } catch {
      queryClient.invalidateQueries({ queryKey: ['building-tree', buildingId] });
      queryClient.invalidateQueries({ queryKey: ['building', buildingId] });
    }
  };

  // Mutations
  const initLayoutMutation = useMutation({
    mutationFn: async (layout) => {
      const res = await buildingService.initLayout(buildingId, layout);
      await invalidateAll();
      return res;
    },
    onSuccess: () => {
      showToast('Standard floors and rooms layout initialized.', 'success');
    },
    onError: (err) => showToast(err.message || 'Layout setup failed', 'error'),
  });

  const addFloorMutation = useMutation({
    mutationFn: async (name) => {
      const res = await floorService.create(buildingId, {
        name,
        floorNumber: floors.length,
      });
      await invalidateAll();
      return res;
    },
    onSuccess: (newFloor) => {
      if (newFloor?.id) setActiveFloorId(newFloor.id);
      setCustomFloorModalOpen(false);
      setNewFloorName('');
      if (newFloor?.queuedOffline) {
        showToast(`Offline mode: Floor "${newFloor.name}" saved locally.`, 'info');
      } else {
        showToast(`Floor "${newFloor.name}" added.`, 'success');
      }
    },
    onError: (err) => showToast(err.message || 'Failed to add floor', 'error'),
  });

  const deleteFloorMutation = useMutation({
    mutationFn: async (floorId) => {
      await floorService.remove(floorId);
      await invalidateAll();
    },
    onSuccess: () => {
      setDeletingFloor(null);
      showToast('Floor removed.', 'info');
    },
    onError: (err) => showToast(err.message || 'Failed to delete floor', 'error'),
    onSettled: () => {
      setDeletingFloor(null);
    },
  });

  const duplicateFloorMutation = useMutation({
    mutationFn: async ({ floorId, name }) => {
      const res = await floorService.duplicate(floorId, { name, copyMeasurements: true });
      await invalidateAll();
      return res;
    },
    onSuccess: (created) => {
      setActiveFloorId(created.id);
      showToast(`Floor duplicated as "${created.name}".`, 'success');
    },
    onError: (err) => showToast(err.message || 'Duplication failed', 'error'),
  });

  const addRoomMutation = useMutation({
    mutationFn: async ({ floorId, name }) => {
      const res = await roomService.create(floorId, { name });
      await invalidateAll();
      return res;
    },
    onSuccess: (newRoom) => {
      setCustomRoomFloorId(null);
      setNewRoomName('');
      if (newRoom?.queuedOffline) {
        showToast(`Offline mode: Room "${newRoom.name}" saved locally.`, 'info');
      } else {
        showToast(`Room "${newRoom.name}" added.`, 'success');
      }
    },
    onError: (err) => showToast(err.message || 'Failed to add room', 'error'),
  });

  const deleteRoomMutation = useMutation({
    mutationFn: async (roomId) => {
      setSelectedRoom(null);
      await roomService.remove(roomId);
      await invalidateAll();
    },
    onSuccess: () => {
      setSelectedRoom(null);
      setDeletingRoom(null);
      showToast('Room deleted.', 'info');
    },
    onError: (err) => showToast(err.message || 'Failed to delete room', 'error'),
    onSettled: () => {
      setSelectedRoom(null);
      setDeletingRoom(null);
    },
  });

  const addMeasurementMutation = useMutation({
    mutationFn: ({ roomId, payload }) => measurementService.create(roomId, payload),
    onSuccess: (res) => {
      invalidateAll();
      if (res?.queuedOffline) {
        showToast('Offline mode: Measurement saved locally.', 'info');
      } else {
        showToast('Measurement saved.', 'success');
      }
    },
    onError: (err) => showToast(err.message || 'Save failed', 'error'),
  });

  const updateMeasurementMutation = useMutation({
    mutationFn: ({ id, payload }) => measurementService.update(id, payload),
    onSuccess: (res) => {
      invalidateAll();
      if (res?.queuedOffline) {
        showToast('Offline mode: Measurement updated locally.', 'info');
      } else {
        showToast('Measurement updated.', 'success');
      }
    },
    onError: (err) => showToast(err.message || 'Update failed', 'error'),
  });

  const deleteMeasurementMutation = useMutation({
    mutationFn: (id) => measurementService.remove(id),
    onSuccess: () => {
      invalidateAll();
      setDeletingMeasurement(null);
      showToast('Measurement removed.', 'info');
    },
    onError: (err) => showToast(err.message || 'Delete failed', 'error'),
  });

  const deleteStaircaseMutation = useMutation({
    mutationFn: async (id) => {
      for (const sc of allStaircases) {
        try {
          await staircaseService.remove(sc.id);
        } catch (e) {
          console.warn('Delete staircase error:', e);
        }
      }
      await invalidateAll();
    },
    onSuccess: () => {
      setDeletingStaircase(null);
      showToast('Staircase deleted.', 'info');
    },
    onError: (err) => showToast(err.message || 'Failed to delete staircase', 'error'),
    onSettled: () => {
      setDeletingStaircase(null);
    },
  });

  // Add Room Modal Helpers
  const openAddRoomModal = (floorId) => {
    setCustomRoomFloorId(floorId);
    setNewRoomName('');
    setNewRoomRows([createDimensionRow()]);
    setNewRoomSurface('FLOOR_TILES');
    setNewRoomCustomName('');
    setNewRoomError('');
  };

  const handleSelectRoomPreset = (presetName) => {
    setNewRoomName(presetName);
    const def = STANDARD_ROOM_DEFAULTS[presetName.toLowerCase().trim()];
    if (def) {
      setNewRoomRows((prev) => {
        const rest = prev.slice(1);
        const first = prev[0] || createDimensionRow();
        return [
          {
            ...first,
            mode: 'DIMENSIONS',
            width: String(def.width),
            length: String(def.length),
          },
          ...rest,
        ];
      });
    }
  };

  const newRoomPreview = useMemo(() => {
    return getRowsAreaBreakdown(newRoomRows);
  }, [newRoomRows]);

  const handleCreateRoomWithDimensions = async (e) => {
    e?.preventDefault();
    if (!customRoomFloorId || !newRoomName.trim()) return;
    setNewRoomError('');

    let availableWorkTypes = workTypes;
    if (!availableWorkTypes || availableWorkTypes.length === 0) {
      try {
        availableWorkTypes = await measurementService.listWorkTypes();
      } catch (wtErr) {
        console.error('Failed to fetch work types:', wtErr);
      }
    }

    const built = buildMeasurementPayloadsFromRows({
      rows: newRoomRows,
      roomName: newRoomName,
      surfaceKey: newRoomSurface,
      customName: newRoomCustomName,
      availableWorkTypes,
    });

    if (built.error) {
      setNewRoomError(built.error);
      return;
    }

    setIsAddingRoom(true);
    try {
      const initialMeasurements = built.items.map((item) => item.payload);
      const createdRoom = await roomService.create(customRoomFloorId, {
        name: newRoomName.trim(),
        initialMeasurements: initialMeasurements.length > 0 ? initialMeasurements : undefined,
      });

      // Await cache refetch while isAddingRoom remains true, so the room appears immediately when the modal closes
      await invalidateAll();
      setCustomRoomFloorId(null);
      setNewRoomName('');
      setNewRoomRows([createDimensionRow()]);
      setNewRoomSurface('FLOOR_TILES');
      setNewRoomCustomName('');
      showToast(
        createdRoom?.queuedOffline
          ? `Offline mode: Room "${createdRoom.name}" saved locally.`
          : `Room "${createdRoom.name}" added successfully.`,
        'success'
      );
    } catch (err) {
      setNewRoomError(err.message || 'Failed to add room');
    } finally {
      setIsAddingRoom(false);
    }
  };

  // Helper to filter measurements for a room by surface key
  const getMeasurementsForSurface = (room, surfaceKey) => {
    const { floorMeasList, wallMeasList, otherMeasList } = getRoomDisplayData(room);
    if (surfaceKey === 'WALL_TILES') return wallMeasList;
    if (surfaceKey === 'CUSTOM') return otherMeasList;
    return floorMeasList;
  };

  // When selectedRoom changes, initialize modal fields
  useEffect(() => {
    if (!selectedRoom) return;
    const {
      widthRaw,
      lengthRaw,
      floorMeasList,
      wallMeasList,
      otherMeasList,
    } = getRoomDisplayData(selectedRoom);
    setEditRoomName(selectedRoom.name || '');
    setEditError('');

    let currentSurface = 'FLOOR_TILES';
    if (floorMeasList.length === 0 && wallMeasList.length > 0) {
      currentSurface = 'WALL_TILES';
    } else if (floorMeasList.length === 0 && wallMeasList.length === 0 && otherMeasList.length > 0) {
      currentSurface = 'CUSTOM';
    }
    setEditSurface(currentSurface);

    const activeMeasList =
      currentSurface === 'WALL_TILES'
        ? wallMeasList
        : currentSurface === 'CUSTOM'
          ? otherMeasList
          : floorMeasList;

    setEditRows(
      measurementsToRows(
        activeMeasList,
        currentSurface === 'FLOOR_TILES' ? widthRaw : '',
        currentSurface === 'FLOOR_TILES' ? lengthRaw : ''
      )
    );

    const firstCustom = otherMeasList[0];
    setEditCustomName(
      currentSurface === 'CUSTOM' && firstCustom?.name
        ? firstCustom.name.replace(selectedRoom.name || '', '').trim()
        : ''
    );
  }, [selectedRoom, workTypes]);

  // When surface is toggled in edit room modal, switch to existing rows for that surface if available
  const handleSelectEditSurface = (surfaceKey) => {
    setEditSurface(surfaceKey);
    if (!selectedRoom) return;

    const targetMeasList = getMeasurementsForSurface(selectedRoom, surfaceKey);
    const { widthRaw, lengthRaw } = getRoomDisplayData(selectedRoom);

    if (targetMeasList.length > 0) {
      setEditRows(measurementsToRows(targetMeasList));
      if (surfaceKey === 'CUSTOM') {
        const firstCustom = targetMeasList[0];
        setEditCustomName(firstCustom?.name ? firstCustom.name.replace(selectedRoom.name || '', '').trim() : '');
      }
    } else {
      setEditRows(
        measurementsToRows(
          [],
          surfaceKey === 'FLOOR_TILES' ? widthRaw : '',
          surfaceKey === 'FLOOR_TILES' ? lengthRaw : ''
        )
      );
      if (surfaceKey === 'CUSTOM') {
        setEditCustomName('');
      }
    }
  };

  // Selected work type for edit room modal
  const selectedEditWorkType = useMemo(() => {
    return resolveWorkType(editSurface, workTypes);
  }, [workTypes, editSurface]);

  // Live preview area for edit room modal
  const editPreview = useMemo(() => {
    return getRowsAreaBreakdown(editRows);
  }, [editRows]);

  // Handle Save Dimensions from the Room Modal
  const handleSaveRoomDimensions = async (e) => {
    e?.preventDefault();
    if (!selectedRoom) return;
    setEditError('');

    let availableWorkTypes = workTypes;
    if (!availableWorkTypes || availableWorkTypes.length === 0) {
      try {
        availableWorkTypes = await measurementService.listWorkTypes();
      } catch (wtErr) {
        console.error('Failed to fetch work types:', wtErr);
      }
    }

    const built = buildMeasurementPayloadsFromRows({
      rows: editRows,
      roomName: editRoomName.trim() || selectedRoom.name,
      surfaceKey: editSurface,
      customName: editCustomName,
      availableWorkTypes,
    });

    if (built.error) {
      setEditError(built.error);
      return;
    }
    if (built.items.length === 0) {
      setEditError('Please enter width & length or area for at least one row.');
      return;
    }

    setIsSavingRoom(true);
    try {
      // If room name changed, update room name
      if (editRoomName.trim() && editRoomName.trim() !== selectedRoom.name) {
        await roomService.update(selectedRoom.id, { name: editRoomName.trim() });
      }

      const existingForSurface = getMeasurementsForSurface(selectedRoom, editSurface);
      const keptIds = new Set(built.items.map((item) => item.rowId).filter(Boolean));

      for (const existing of existingForSurface) {
        if (existing.id && !keptIds.has(existing.id)) {
          await measurementService.remove(existing.id);
        }
      }

      let savedOffline = false;
      for (const item of built.items) {
        let res;
        if (item.rowId) {
          res = await measurementService.update(item.rowId, item.payload);
        } else {
          res = await measurementService.create(selectedRoom.id, item.payload);
        }
        if (res?.queuedOffline) savedOffline = true;
      }

      await invalidateAll();
      setSelectedRoom(null);
      showToast(
        savedOffline
          ? `Offline mode: Updated ${editRoomName.trim() || selectedRoom.name} locally.`
          : `Updated ${editRoomName.trim() || selectedRoom.name} dimensions.`,
        'success'
      );
    } catch (err) {
      setEditError(err.message || 'Failed to save dimensions');
    } finally {
      setIsSavingRoom(false);
    }
  };

  // Handle Save Staircase Measurement (Single shared staircase for all floors)
  const handleSaveStaircase = async (payload) => {
    const targetFloor = floors[0] || activeFloor;
    if (!targetFloor && !payload.id && !buildingStaircase) {
      throw new Error('Please add a floor level first.');
    }

    const existingStaircase = payload.id
      ? allStaircases.find((s) => s.id === payload.id)
      : (buildingStaircase || allStaircases[0]);

    if (existingStaircase) {
      await staircaseService.update(existingStaircase.id, payload);
      // Clean up any extra duplicate staircases from previous testing
      if (allStaircases.length > 1) {
        for (const extra of allStaircases.slice(1)) {
          try {
            await staircaseService.remove(extra.id);
          } catch (e) {
            console.warn('Cleanup extra staircase:', e);
          }
        }
      }
      showToast('Staircase updated.', 'success');
    } else {
      let staircaseRoom = (targetFloor.rooms || []).find((r) =>
        r.name?.toLowerCase().includes('stair')
      );

      if (!staircaseRoom) {
        staircaseRoom = await roomService.create(targetFloor.id, {
          name: payload.name || 'Main Staircase',
        });
      }

      await staircaseService.create(staircaseRoom.id, payload);
      showToast('Staircase added successfully.', 'success');
    }

    await invalidateAll();
    setStaircaseOpen(false);
    setEditingStaircase(null);
  };

  // WhatsApp share
  const handleSharePdf = async () => {
    if (floors.length === 0) {
      showToast('No floors or measurements to share yet.', 'warning');
      return;
    }
    setIsSharingPdf(true);
    try {
      await shareMeasurementsOnWhatsApp({
        building: building || tree.building,
        floors,
        totalArea: totalBuildingMeasuredArea,
        staircase: buildingStaircase,
        showToast,
      });
    } catch (err) {
      console.error('Share failed:', err);
      showToast('Failed to share PDF. Please try again.', 'error');
    } finally {
      setIsSharingPdf(false);
    }
  };

  if (treeQuery.isLoading) {
    return <LoadingSkeleton lines={6} height={70} />;
  }

  if (treeQuery.isError) {
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <div className="card" style={{ textAlign: 'center', padding: '1.5rem', margin: '0.5rem 0' }}>
        <p style={{ color: isOffline ? '#f59e0b' : 'var(--danger)', fontSize: '0.86rem', margin: '0 0 0.8rem' }}>
          {isOffline
            ? 'Offline Mode: This building layout has not been cached on this device yet. Please connect to internet once to view it offline.'
            : (treeQuery.error?.message || 'Failed to load building measurements.')}
        </p>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => treeQuery.refetch()}
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      {/* 1. Empty State if 0 floors */}
      {floors.length === 0 && (
        <div
          className="card"
          style={{
            padding: '2.5rem 1.5rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.65rem',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <Layers size={32} color="var(--primary)" />
          <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#ffffff' }}>
            No floors in this building yet
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 0.5rem', maxWidth: 360 }}>
            Start by adding a floor level. You can choose from presets like Ground Floor or enter a custom name.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ padding: '0.45rem 1rem', fontSize: '0.84rem' }}
            onClick={() => setCustomFloorModalOpen(true)}
          >
            <Plus size={14} /> Add Floor
          </button>
        </div>
      )}

      {/* 2. Floor Switcher & Action Toolbar */}
      {floors.length > 0 && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
          }}
        >
          {/* Floor selection tabs */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            {floors.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${activeFloorId === f.id ? 'btn-primary' : 'btn-secondary'}`}
                style={{
                  fontSize: '0.78rem',
                  minHeight: 28,
                  padding: '0.2rem 0.65rem',
                  fontWeight: activeFloorId === f.id ? 700 : 500,
                }}
                onClick={() => setActiveFloorId(f.id)}
              >
                {f.name} ({f.rooms?.length || 0})
              </button>
            ))}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.76rem', minHeight: 28, padding: '0.2rem 0.55rem' }}
              onClick={() => setCustomFloorModalOpen(true)}
              title="Add New Floor"
            >
              <Plus size={13} /> Floor
            </button>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.76rem', minHeight: 28, padding: '0.2rem 0.55rem' }}
              onClick={() => openAddRoomModal(activeFloorId)}
              disabled={!activeFloorId}
              title="Add Room to Active Floor"
            >
              <Plus size={13} /> Add Room
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{
                fontSize: '0.76rem',
                minHeight: 28,
                padding: '0.2rem 0.55rem',
                color: buildingStaircaseSteps > 0 ? 'var(--primary)' : 'inherit',
                fontWeight: buildingStaircaseSteps > 0 ? 600 : 400,
              }}
              onClick={() => {
                setEditingStaircase(buildingStaircase);
                setStaircaseOpen(true);
              }}
              title="Staircase Step Count (All Floors)"
            >
              <Ruler size={13} /> Staircase ({buildingStaircaseSteps})
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.76rem', minHeight: 28, padding: '0.2rem 0.55rem' }}
              onClick={handleSharePdf}
              disabled={isSharingPdf || floors.length === 0}
              title="Share PDF via WhatsApp"
            >
              <Share2 size={13} color="var(--primary)" /> {isSharingPdf ? 'Sharing...' : 'Share PDF'}
            </button>

            {activeFloor && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.76rem', minHeight: 28, padding: '0.2rem 0.45rem', color: '#f87171' }}
                onClick={() => setDeletingFloor(activeFloor)}
                title={`Delete ${activeFloor.name}`}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. The Exact Room Dimensions Overview Card (Matches User Request) */}
      {floors.length > 0 && activeFloor && (
        <div
          className="card"
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '0.85rem 1rem',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.25)',
          }}
        >
          {/* Card Header: Room Dimensions Overview ({count} Rooms):     Total: {totalArea} sq ft */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: '0.25rem',
              flexWrap: 'wrap',
              gap: '0.5rem',
            }}
          >
            <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#ffffff', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              Room Dimensions Overview ({activeFloorRooms.length} Rooms):
              {(isAddingRoom || deleteRoomMutation.isPending || treeQuery.isFetching) && (
                <RefreshCw size={13} className="spin" color="var(--primary)" />
              )}
            </div>
            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
              Total: {activeFloorRoomsArea} sq ft
            </div>
          </div>

          <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginBottom: '0.75rem' }}>
            Click any room to view or adjust width and length
          </div>

          {/* Vertical Stack of Room Cards ONLY (Staircase kept separate on top button) */}
          {activeFloorRooms.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '1.5rem',
                color: 'var(--text-muted)',
                fontSize: '0.82rem',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <div>No rooms on {activeFloor.name} yet.</div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', marginTop: '0.25rem' }}
                onClick={() => openAddRoomModal(activeFloor.id)}
              >
                <Plus size={13} /> Add Room
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {activeFloorRooms.map((room) => {
                const {
                  hasFloor,
                  floorWidthFormatted,
                  floorLengthFormatted,
                  widthFormatted,
                  lengthFormatted,
                  floorMeasList,
                  wallMeasList,
                  otherMeasList,
                  totalArea,
                } = getRoomDisplayData(room);

                const renderMeasValueFragment = (m) => {
                  const isDirect =
                    m.inputMethod === 'DIRECT_AREA' ||
                    (!m.widthRaw &&
                      !m.heightRaw &&
                      !m.widthFt &&
                      !m.heightFt &&
                      !m.lengthRaw &&
                      !m.lengthFt &&
                      Number(m.directArea || m.netArea || 0) > 0);
                  if (isDirect) {
                    return (
                      <>
                        Area:{' '}
                        <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>
                          {Math.round(Number(m.directArea || m.netArea || 0))} sq ft
                        </strong>
                      </>
                    );
                  }
                  return (
                    <>
                      Width:{' '}
                      <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>
                        {formatDimensionDisplay(m.widthRaw || m.heightRaw || m.widthFt || m.heightFt)}
                      </strong>{' '}
                      • Length:{' '}
                      <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>
                        {formatDimensionDisplay(m.lengthRaw || m.lengthFt)}
                      </strong>
                    </>
                  );
                };

                const renderSurfaceSummaryLine = (list, surfaceLabel) => {
                  if (!list || list.length === 0) return null;
                  if (list.length === 1) {
                    return (
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                        {surfaceLabel}: {renderMeasValueFragment(list[0])}
                      </div>
                    );
                  }
                  return (
                    <div
                      style={{
                        fontSize: '0.78rem',
                        color: '#94a3b8',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '0.35rem',
                      }}
                    >
                      <span style={{ flexShrink: 0 }}>{surfaceLabel}:</span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                        {list.map((m, idx) => (
                          <div key={m.id || `${surfaceLabel}-${idx}`}>
                            {idx > 0 && <strong style={{ color: 'var(--primary)' }}>+ </strong>}
                            <span style={{ color: '#cbd5e1', fontWeight: 600 }}>({idx + 1}) </span>
                            {renderMeasValueFragment(m)}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                };

                const customGroupLabel =
                  otherMeasList.length > 0
                    ? (otherMeasList[0].name
                        ? otherMeasList[0].name.replace(room.name || '', '').replace(/\s*#\d+$/, '').trim()
                        : '') || 'Custom'
                    : 'Custom';

                return (
                  <div
                    key={room.id}
                    onClick={() => setSelectedRoom(room)}
                    style={{
                      cursor: 'pointer',
                      padding: '0.65rem 0.85rem',
                      borderRadius: 'var(--radius-sm)',
                      background: 'rgba(30, 41, 59, 0.55)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      transition: 'all 0.15s ease',
                    }}
                    className="room-dimension-card"
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.92rem', fontWeight: 700, color: '#ffffff' }}>
                        {room.name}
                      </span>
                      <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
                        {totalArea} sq ft
                      </span>
                    </div>

                    {floorMeasList.length > 0 ? (
                      renderSurfaceSummaryLine(floorMeasList, 'Floor')
                    ) : hasFloor ? (
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                        Floor: Width: <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>{floorWidthFormatted || widthFormatted}</strong> • Length:{' '}
                        <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>{floorLengthFormatted || lengthFormatted}</strong>
                      </div>
                    ) : null}

                    {renderSurfaceSummaryLine(wallMeasList, 'Walls')}

                    {renderSurfaceSummaryLine(otherMeasList, customGroupLabel)}

                    {floorMeasList.length === 0 && !hasFloor && wallMeasList.length === 0 && otherMeasList.length === 0 && (
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                        Floor: Width: <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>{widthFormatted}</strong> • Length:{' '}
                        <strong style={{ color: '#f1f5f9', fontWeight: 700 }}>{lengthFormatted}</strong>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. Adjust Room Dimensions Modal (Opens on Room Click) */}
      {selectedRoom && (
        <Modal
          isOpen={Boolean(selectedRoom)}
          onClose={() => setSelectedRoom(null)}
          title={`Adjust Room Dimensions — ${selectedRoom.name}`}
          maxWidth={480}
        >
          <form onSubmit={handleSaveRoomDimensions}>
            {editError && (
              <div className="alert alert-error" style={{ marginBottom: '0.75rem', padding: '0.5rem 0.75rem' }}>
                {editError}
              </div>
            )}

            <div className="form-group" style={{ marginBottom: '0.65rem' }}>
              <label className="form-label" style={{ fontSize: '0.78rem' }}>
                Room / Area Name
              </label>
              <input
                type="text"
                className="form-input"
                style={{ minHeight: 36, fontSize: '0.88rem' }}
                value={editRoomName}
                onChange={(e) => setEditRoomName(e.target.value)}
                placeholder="e.g. Hall, Master Bedroom, Kitchen..."
              />
            </div>

            {/* Multiple Rows with Infinite Scroll between Width & Length and Area */}
            <RoomDimensionRowsInput rows={editRows} onChange={setEditRows} />

            {/* Surface or Work Type Selection (Floor, Walls, Custom) */}
            <div className="form-group" style={{ marginBottom: '0.85rem' }}>
              <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '0.4rem' }}>
                Surface or Work Type
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {[
                  { key: 'FLOOR_TILES', label: 'Floor' },
                  { key: 'WALL_TILES', label: 'Walls' },
                  { key: 'CUSTOM', label: 'Custom' },
                ].map((st) => {
                  const isSelected = editSurface === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => handleSelectEditSurface(st.key)}
                      style={{
                        fontSize: '0.78rem',
                        padding: '0.38rem 0.85rem',
                        cursor: 'pointer',
                        borderRadius: 'var(--radius-full)',
                        background: isSelected ? 'var(--primary)' : 'rgba(30, 41, 59, 0.65)',
                        color: isSelected ? '#042f2e' : '#e2e8f0',
                        border: isSelected ? '1px solid var(--primary)' : '1px solid rgba(255, 255, 255, 0.12)',
                        fontWeight: isSelected ? 700 : 500,
                        boxShadow: isSelected ? '0 2px 8px rgba(20, 184, 166, 0.35)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {editSurface === 'CUSTOM' && (
              <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem' }}>
                  Custom Surface / Work Name
                </label>
                <input
                  type="text"
                  className="form-input"
                  style={{ minHeight: 36, fontSize: '0.88rem' }}
                  value={editCustomName}
                  onChange={(e) => setEditCustomName(e.target.value)}
                  placeholder="e.g. Skirting, Granite Border, Balcony Cladding..."
                />
              </div>
            )}

            {/* Live Calculated Area Preview Banner */}
            {editPreview.total > 0 && (
              <div
                style={{
                  background: 'rgba(20, 184, 166, 0.12)',
                  border: '1px solid rgba(20, 184, 166, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.55rem 0.85rem',
                  marginBottom: '1rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Total Area:</span>
                <span style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
                  {editPreview.displayText}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setDeletingRoom(selectedRoom)}
                disabled={isSavingRoom || deleteRoomMutation.isPending}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
              >
                <Trash2 size={13} /> Delete Room
              </button>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSelectedRoom(null)}
                  disabled={isSavingRoom}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={
                    isSavingRoom ||
                    !editRows.some((r) =>
                      r.mode === 'AREA'
                        ? String(r.area || '').trim()
                        : String(r.width || '').trim() || String(r.length || '').trim()
                    )
                  }
                >
                  {isSavingRoom ? 'Saving...' : 'Save Dimensions'}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* 5. Custom Floor Modal */}
      {customFloorModalOpen && (
        <Modal
          isOpen={customFloorModalOpen}
          onClose={() => setCustomFloorModalOpen(false)}
          title="Add New Floor Level"
          maxWidth={440}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newFloorName.trim()) {
                addFloorMutation.mutate(newFloorName.trim());
              }
            }}
          >
            <div className="form-group" style={{ marginBottom: '0.75rem' }}>
              <label className="form-label">Floor Name</label>
              <input
                type="text"
                className="form-input"
                value={newFloorName}
                onChange={(e) => setNewFloorName(e.target.value)}
                placeholder="e.g. Ground Floor, 1st Floor, Terrace..."
              />
            </div>

            <div>
              <div className="muted" style={{ fontSize: '0.78rem', marginBottom: '0.45rem' }}>
                Quick options:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {FLOOR_PRESETS.map((preset) => {
                  const isSelected = newFloorName.trim().toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewFloorName(preset)}
                      style={{
                        fontSize: '0.78rem',
                        padding: '0.35rem 0.75rem',
                        cursor: 'pointer',
                        borderRadius: 'var(--radius-full)',
                        background: isSelected ? 'var(--primary)' : 'rgba(30, 41, 59, 0.65)',
                        color: isSelected ? '#042f2e' : '#e2e8f0',
                        border: isSelected ? '1px solid var(--primary)' : '1px solid rgba(255, 255, 255, 0.12)',
                        fontWeight: isSelected ? 700 : 500,
                        boxShadow: isSelected ? '0 2px 8px rgba(20, 184, 166, 0.35)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCustomFloorModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!newFloorName.trim() || addFloorMutation.isPending}
              >
                {addFloorMutation.isPending ? 'Adding...' : 'Add Floor'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* 6. Custom Room Modal */}
      {Boolean(customRoomFloorId) && (
        <Modal
          isOpen={Boolean(customRoomFloorId)}
          onClose={() => setCustomRoomFloorId(null)}
          title="Add New Room"
          maxWidth={480}
        >
          <form onSubmit={handleCreateRoomWithDimensions}>
            {newRoomError && (
              <div className="alert alert-error" style={{ marginBottom: '0.75rem', padding: '0.5rem 0.75rem' }}>
                {newRoomError}
              </div>
            )}

            <div className="form-group" style={{ marginBottom: '0.75rem' }}>
              <label className="form-label">Room / Area Name</label>
              <input
                type="text"
                className="form-input"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="e.g. Hall, Master Bedroom, Kitchen..."
              />
            </div>

            {/* Quick Room Presets */}
            <div style={{ marginBottom: '0.85rem' }}>
              <div className="muted" style={{ fontSize: '0.76rem', marginBottom: '0.4rem' }}>
                Quick options (tap to select &amp; fill standard dimensions):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {ROOM_PRESETS.map((p) => {
                  const isSelected = newRoomName.trim().toLowerCase() === p.toLowerCase();
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSelectRoomPreset(p)}
                      style={{
                        fontSize: '0.76rem',
                        padding: '0.3rem 0.65rem',
                        cursor: 'pointer',
                        borderRadius: 'var(--radius-full)',
                        background: isSelected ? 'var(--primary)' : 'rgba(30, 41, 59, 0.65)',
                        color: isSelected ? '#042f2e' : '#e2e8f0',
                        border: isSelected ? '1px solid var(--primary)' : '1px solid rgba(255, 255, 255, 0.12)',
                        fontWeight: isSelected ? 700 : 500,
                        boxShadow: isSelected ? '0 2px 8px rgba(20, 184, 166, 0.35)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Multiple Rows with Infinite Scroll between Width & Length and Area */}
            <RoomDimensionRowsInput rows={newRoomRows} onChange={setNewRoomRows} />

            {/* Surface or Work Type Selection (Floor, Walls, Custom) */}
            <div className="form-group" style={{ marginBottom: '0.85rem' }}>
              <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '0.4rem' }}>
                Surface or Work Type
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {[
                  { key: 'FLOOR_TILES', label: 'Floor' },
                  { key: 'WALL_TILES', label: 'Walls' },
                  { key: 'CUSTOM', label: 'Custom' },
                ].map((st) => {
                  const isSelected = newRoomSurface === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setNewRoomSurface(st.key)}
                      style={{
                        fontSize: '0.78rem',
                        padding: '0.38rem 0.85rem',
                        cursor: 'pointer',
                        borderRadius: 'var(--radius-full)',
                        background: isSelected ? 'var(--primary)' : 'rgba(30, 41, 59, 0.65)',
                        color: isSelected ? '#042f2e' : '#e2e8f0',
                        border: isSelected ? '1px solid var(--primary)' : '1px solid rgba(255, 255, 255, 0.12)',
                        fontWeight: isSelected ? 700 : 500,
                        boxShadow: isSelected ? '0 2px 8px rgba(20, 184, 166, 0.35)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {newRoomSurface === 'CUSTOM' && (
              <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem' }}>
                  Custom Surface / Work Name
                </label>
                <input
                  type="text"
                  className="form-input"
                  style={{ minHeight: 36, fontSize: '0.88rem' }}
                  value={newRoomCustomName}
                  onChange={(e) => setNewRoomCustomName(e.target.value)}
                  placeholder="e.g. Skirting, Granite Border, Balcony Cladding..."
                />
              </div>
            )}

            {/* Live Calculated Area Preview Banner */}
            {newRoomPreview.total > 0 && (
              <div
                style={{
                  background: 'rgba(20, 184, 166, 0.12)',
                  border: '1px solid rgba(20, 184, 166, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.55rem 0.85rem',
                  marginBottom: '1rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Total Area:</span>
                <span style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
                  {newRoomPreview.displayText}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCustomRoomFloorId(null)}
                disabled={isAddingRoom}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isAddingRoom || !newRoomName.trim()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                {isAddingRoom ? (
                  <>
                    <RefreshCw size={13} className="spin" />
                    Adding Room...
                  </>
                ) : (
                  'Add Room'
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* 7. Staircase Modal (Step Count only) */}
      <StaircaseFormModal
        isOpen={staircaseOpen}
        onClose={() => {
          setStaircaseOpen(false);
          setEditingStaircase(null);
        }}
        onSubmit={handleSaveStaircase}
        onDelete={(sc) => {
          setStaircaseOpen(false);
          setDeletingStaircase(sc || editingStaircase);
        }}
        initialData={editingStaircase}
      />

      {/* 8. Delete Floor Confirmation */}
      <ConfirmationDialog
        isOpen={Boolean(deletingFloor)}
        onClose={() => !deleteFloorMutation.isPending && setDeletingFloor(null)}
        onConfirm={() => deleteFloorMutation.mutate(deletingFloor.id)}
        title="Delete Floor Level"
        message={`Delete "${deletingFloor?.name}"? All rooms and measurements on this floor will be removed.`}
        confirmLabel={deleteFloorMutation.isPending ? 'Deleting...' : 'Delete Floor'}
        confirmVariant="danger"
        isLoading={deleteFloorMutation.isPending}
      />

      {/* 9. Delete Room Confirmation */}
      <ConfirmationDialog
        isOpen={Boolean(deletingRoom)}
        onClose={() => !deleteRoomMutation.isPending && setDeletingRoom(null)}
        onConfirm={() => deleteRoomMutation.mutate(deletingRoom.id)}
        title="Delete Room"
        message={`Delete "${deletingRoom?.name}"? All measurements in this room will be removed.`}
        confirmLabel={deleteRoomMutation.isPending ? 'Deleting...' : 'Delete Room'}
        confirmVariant="danger"
        isLoading={deleteRoomMutation.isPending}
      />

      {/* 10. Delete Staircase Confirmation */}
      <ConfirmationDialog
        isOpen={Boolean(deletingStaircase)}
        onClose={() => !deleteStaircaseMutation.isPending && setDeletingStaircase(null)}
        onConfirm={() => deleteStaircaseMutation.mutate(deletingStaircase.id)}
        title="Delete Staircase"
        message={`Delete staircase "${deletingStaircase?.name}"?`}
        confirmLabel={deleteStaircaseMutation.isPending ? 'Deleting...' : 'Delete Staircase'}
        confirmVariant="danger"
        isLoading={deleteStaircaseMutation.isPending}
      />
    </div>
  );
}
