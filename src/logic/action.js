// The hero's "show a move" action: plays one clip in place, then hands control back. Pure logic.
//
// Rules: it starts only on foot and standing still; pressing again while a clip plays jumps to the
// next clip; any movement input (or getting on the bicycle) cancels it.

export function createAction(clipCount) {
  return { clipCount, next: 0, playing: -1, time: 0, duration: 0 };
}

export function actionAllowed(ctx) {
  return Boolean(ctx.onFoot) && !ctx.moving;
}

/**
 * The action key. `durations[i]` is the length of clip `i` in seconds.
 * Returns the clip index that starts now, or -1 if nothing happens.
 */
export function pressAction(state, ctx, durations) {
  if (state.clipCount <= 0 || !actionAllowed(ctx)) return -1;
  const index = state.next % state.clipCount;
  state.next = (index + 1) % state.clipCount;
  state.playing = index;
  state.time = 0;
  state.duration = Math.max(0, durations[index] || 0);
  return index;
}

/** Advance the clock. Returns 'ended' | 'cancelled' | null. */
export function tickAction(state, dt, ctx) {
  if (state.playing < 0) return null;
  if (!actionAllowed(ctx)) {
    state.playing = -1;
    return 'cancelled';
  }
  state.time += dt;
  if (state.time >= state.duration) {
    state.playing = -1;
    return 'ended';
  }
  return null;
}
