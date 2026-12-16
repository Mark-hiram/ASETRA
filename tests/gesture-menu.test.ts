import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_GESTURE_PREFS,
  DEFAULT_HOLD_TO_CONFIRM_MS,
  LowPassPointFilter,
  advanceDwellConfirmState,
  buildGestureMenuItems,
  createInitialDwellState,
  detectGestureCameraAvailability,
  evaluatePinchState,
  findHoveredMenuItemId,
  loadGesturePrefs,
  mapNormalizedLandmarkToViewport,
  saveGesturePrefs,
} from '../src/lib/gestureMenu';
import type { Point2D, StorageLike } from '../src/lib/gestureMenu';
import { isRoutePermitted } from '../src/lib/navigation';

function makeHandLandmarks(opts: {
  palmScale: number;
  pinchGap: number;
  origin?: { x: number; y: number };
}): Point2D[] {
  const ox = opts.origin?.x ?? 0.5;
  const oy = opts.origin?.y ?? 0.6;
  const pts: Point2D[] = Array.from({ length: 21 }, () => ({ x: ox, y: oy }));
  pts[0] = { x: ox, y: oy }; // WRIST
  pts[5] = { x: ox - opts.palmScale * 0.25, y: oy - opts.palmScale * 0.85 }; // INDEX_MCP
  pts[9] = { x: ox, y: oy - opts.palmScale }; // MIDDLE_MCP (distance = palmScale)
  pts[4] = { x: ox - opts.pinchGap * 0.5, y: oy - opts.palmScale * 1.1 }; // THUMB_TIP
  pts[8] = { x: ox + opts.pinchGap * 0.5, y: oy - opts.palmScale * 1.1 }; // INDEX_TIP
  return pts;
}

describe('ASETRA Hand-Gesture Hologram Menu Logic', () => {
  it('smooths fingertip movement with LowPassPointFilter and suppresses micro-jitter', () => {
    const filter = new LowPassPointFilter(0.35, 0.005);
    const p1 = filter.update({ x: 0.2, y: 0.3 });
    assert.deepEqual(p1, { x: 0.2, y: 0.3 });

    // Micro jitter smaller than deadzone keeps previous value
    const pJitter = filter.update({ x: 0.201, y: 0.301 });
    assert.deepEqual(pJitter, { x: 0.2, y: 0.3 });

    // Large step moves smoothly via EMA (0.35 * 0.8 + 0.65 * 0.2 = 0.41)
    const p2 = filter.update({ x: 0.8, y: 0.7 });
    assert.ok(Math.abs(p2.x - 0.41) < 1e-6);
    assert.ok(Math.abs(p2.y - 0.44) < 1e-6);

    // Clamping outside [0, 1]
    filter.reset();
    const clamped = filter.update({ x: -0.4, y: 1.5 });
    assert.deepEqual(clamped, { x: 0, y: 1 });
  });

  it('mirrors normalized landmark X coordinates to viewport pixels accurately', () => {
    const mapped = mapNormalizedLandmarkToViewport({ x: 0.25, y: 0.4 }, 1200, 800, true);
    assert.equal(mapped.nx, 0.75);
    assert.equal(mapped.ny, 0.4);
    assert.equal(mapped.x, 900);
    assert.equal(mapped.y, 320);
  });

  it('detects pinch relative to hand size with hysteresis across near and far hands', () => {
    // Small (far) hand vs large (close) hand with identical relative pinch ratio 0.25 -> both pinch
    const farPinch = makeHandLandmarks({ palmScale: 0.12, pinchGap: 0.03 });
    const closePinch = makeHandLandmarks({ palmScale: 0.36, pinchGap: 0.09 });
    const openHand = makeHandLandmarks({ palmScale: 0.24, pinchGap: 0.16 });

    assert.equal(evaluatePinchState(farPinch).isPinching, true);
    assert.equal(evaluatePinchState(closePinch).isPinching, true);
    assert.equal(evaluatePinchState(openHand).isPinching, false);

    // Hysteresis zone (ratio = 0.42 sits between enter 0.36 and release 0.48)
    const borderline = makeHandLandmarks({ palmScale: 0.2, pinchGap: 0.084 });
    assert.equal(evaluatePinchState(borderline, { wasPinching: false }).isPinching, false);
    assert.equal(evaluatePinchState(borderline, { wasPinching: true }).isPinching, true);
  });

  it('requires full hold-to-confirm pinch duration and prevents accidental or duplicate triggers', () => {
    let state = createInitialDwellState();

    // Accidental brief pinch (< hold duration) does not confirm
    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:assets',
      isPinching: true,
      nowMs: 1000,
      holdDurationMs: DEFAULT_HOLD_TO_CONFIRM_MS,
    });
    assert.equal(state.progress, 0);
    assert.equal(state.confirmedId, null);

    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:assets',
      isPinching: true,
      nowMs: 1275,
      holdDurationMs: DEFAULT_HOLD_TO_CONFIRM_MS,
    });
    assert.ok(state.progress > 0.45 && state.progress < 0.6);
    assert.equal(state.confirmedId, null);

    // Release cancels cleanly
    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:assets',
      isPinching: false,
      nowMs: 1320,
      holdDurationMs: DEFAULT_HOLD_TO_CONFIRM_MS,
    });
    assert.equal(state.progress, 0);
    assert.equal(state.confirmedId, null);

    // Moving between buttons resets dwell timer
    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:assets',
      isPinching: true,
      nowMs: 2000,
    });
    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:faults',
      isPinching: true,
      nowMs: 2400,
    });
    assert.equal(state.progress, 0);
    assert.equal(state.confirmedId, null);

    // Completing hold confirms once and locks until pinch release
    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:faults',
      isPinching: true,
      nowMs: 2400 + DEFAULT_HOLD_TO_CONFIRM_MS,
    });
    assert.equal(state.confirmedId, 'route:faults');

    state = advanceDwellConfirmState(state, {
      hoveredId: 'route:faults',
      isPinching: true,
      nowMs: 3500,
    });
    assert.equal(state.confirmedId, null);
  });

  it('hit-tests stage button bounding boxes cleanly', () => {
    const rects = [
      { id: 'route:assets', left: 900, top: 100, right: 1200, bottom: 160 },
      { id: 'exit', left: 900, top: 180, right: 1200, bottom: 240 },
    ];
    assert.equal(findHoveredMenuItemId(950, 130, rects), 'route:assets');
    assert.equal(findHoveredMenuItemId(1050, 210, rects), 'exit');
    assert.equal(findHoveredMenuItemId(400, 210, rects), null);
  });

  it('filters menu items strictly by user role permissions with zero destructive items', () => {
    const roles = [
      'organisation_admin',
      'asset_manager',
      'technician',
      'staff_member',
      'auditor',
      'management',
    ];

    for (const role of roles) {
      const items = buildGestureMenuItems(role, false);
      const labels = items.map((i) => i.label.toLowerCase());
      assert.equal(items.some((i) => i.kind === 'settings'), true);
      assert.equal(items.some((i) => i.kind === 'exit'), true);

      // Every navigation route must obey isRoutePermitted
      for (const item of items) {
        if (item.kind === 'route') {
          assert.equal(isRoutePermitted(item.route, role, false), true);
        }
      }

      // Never expose destructive actions in the gesture menu
      for (const forbidden of ['delete', 'approve', 'sign out', 'signout', 'wipe', 'revoke']) {
        assert.equal(
          labels.some((l) => l.includes(forbidden)),
          false,
          `Unexpected destructive label for role ${role}`
        );
      }
    }

    // Staff member does not see Work Orders or Reports, while Audits stays permitted
    const staffItems = buildGestureMenuItems('staff_member', false);
    assert.equal(
      staffItems.some((i) => i.kind === 'route' && i.route === 'work_orders'),
      false
    );
    assert.equal(
      staffItems.some(
        (i) =>
          i.kind === 'route' &&
          (i.route === 'accountability_reports' ||
            i.route === 'maint_reports' ||
            i.route === 'finance_reports')
      ),
      false
    );
    assert.equal(
      staffItems.some((i) => i.kind === 'route' && i.route === 'audit_campaigns'),
      true
    );

    // Technician sees Work Orders and Faults
    const techItems = buildGestureMenuItems('technician', false);
    assert.equal(
      techItems.some((i) => i.kind === 'route' && i.route === 'work_orders'),
      true
    );
    assert.equal(
      techItems.some((i) => i.kind === 'route' && i.route === 'faults'),
      true
    );
  });

  it('persists gesture menu preferences per user and defaults to disabled', () => {
    const backing = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
    };

    assert.deepEqual(loadGesturePrefs('uid-1', storage), DEFAULT_GESTURE_PREFS);

    saveGesturePrefs(
      'uid-1',
      { consented: true, enabled: true, smoothingAlpha: 0.45 },
      storage
    );

    assert.deepEqual(loadGesturePrefs('uid-1', storage), {
      consented: true,
      enabled: true,
      smoothingAlpha: 0.45,
    });
    // Another user remains unconsented & disabled
    assert.deepEqual(loadGesturePrefs('uid-2', storage), DEFAULT_GESTURE_PREFS);
  });

  it('shows button on desktop/tablet with camera and hides on narrow phones without front camera', async () => {
    const desktopNoCam = await detectGestureCameraAvailability({
      width: 1280,
      height: 800,
      mediaDevices: {
        getUserMedia: async () => ({} as MediaStream),
        enumerateDevices: async () => [{ kind: 'audioinput', label: 'Mic' }],
      },
    });
    assert.equal(desktopNoCam.showButton, false);

    const desktopWithCam = await detectGestureCameraAvailability({
      width: 1280,
      height: 800,
      mediaDevices: {
        getUserMedia: async () => ({} as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: 'Integrated Webcam' }],
      },
    });
    assert.equal(desktopWithCam.showButton, true);

    const tabletWithCam = await detectGestureCameraAvailability({
      width: 768,
      height: 1024,
      mediaDevices: {
        getUserMedia: async () => ({} as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: '' }],
      },
    });
    assert.equal(tabletWithCam.showButton, true);

    const phoneRearOnly = await detectGestureCameraAvailability({
      width: 390,
      height: 844,
      mediaDevices: {
        getUserMedia: async () => ({} as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: 'Back Camera' }],
      },
    });
    assert.equal(phoneRearOnly.showButton, false);

    const phoneWithFrontCam = await detectGestureCameraAvailability({
      width: 390,
      height: 844,
      mediaDevices: {
        getUserMedia: async () => ({} as MediaStream),
        enumerateDevices: async () => [
          { kind: 'videoinput', label: 'Back Camera' },
          { kind: 'videoinput', label: 'Front Camera' },
        ],
      },
    });
    assert.equal(phoneWithFrontCam.showButton, true);
  });
});
