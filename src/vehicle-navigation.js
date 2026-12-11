const TAU = Math.PI * 2;
export const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

class MinHeap {
  constructor() { this.items = []; }
  push(node) {
    const list = this.items;
    list.push(node);
    let i = list.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (list[parent].f <= node.f) break;
      list[i] = list[parent]; i = parent;
    }
    list[i] = node;
  }
  pop() {
    const list = this.items, first = list[0], last = list.pop();
    if (list.length) {
      let i = 0;
      while (i * 2 + 1 < list.length) {
        let child = i * 2 + 1;
        if (child + 1 < list.length && list[child + 1].f < list[child].f) child++;
        if (list[child].f >= last.f) break;
        list[i] = list[child]; i = child;
      }
      list[i] = last;
    }
    return first;
  }
}

// Hybrid A*: heading is part of the search state. Every curved forward/reverse
// primitive is swept against the actual vehicle hull, not a point-sized grid.
export function planVehicleRoute(start, goal, blocked, options = {}) {
  const step = options.step || 2.2, turn = Math.PI / 8;
  const key = (p) => `${Math.round(p.x / 1.1)},${Math.round(p.z / 1.1)},${Math.round(((p.yaw % TAU + TAU) % TAU) / turn) % 16}`;
  const distance = (p) => Math.hypot(goal.x - p.x, goal.z - p.z);
  const heap = new MinHeap(), costs = new Map();
  const first = { ...start, g: 0, f: distance(start), parent: null, reverse: false };
  heap.push(first); costs.set(key(first), 0);
  let visited = 0;
  while (heap.items.length && visited++ < (options.maxNodes || 3200)) {
    const current = heap.pop();
    if (current.g > costs.get(key(current)) + 0.001) continue;
    if (distance(current) < (options.tolerance || 2.8)) {
      const path = [];
      for (let at = current; at.parent; at = at.parent) path.push({ x: at.x, z: at.z, yaw: at.yaw, reverse: at.reverse });
      return { path: path.reverse(), visited, status: 'ready' };
    }
    for (const direction of [1, -1]) for (const steering of [-1, 0, 1]) {
      let valid = true, pose;
      for (let sample = 1; sample <= 5; sample++) {
        const fraction = sample / 5, yaw = current.yaw + steering * turn * fraction * direction;
        const middle = current.yaw + steering * turn * fraction * direction / 2;
        pose = { x: current.x - Math.sin(middle) * step * fraction * direction,
          z: current.z - Math.cos(middle) * step * fraction * direction, yaw };
        if (Math.hypot(pose.x, pose.z) > (options.radius || 58) || blocked(pose.x, pose.z, pose.yaw)) { valid = false; break; }
      }
      if (!valid) continue;
      const g = current.g + step * (direction < 0 ? 1.6 : 1) + Math.abs(steering) * 0.25 + (current.reverse !== (direction < 0) ? 0.8 : 0);
      const id = key(pose);
      if (g >= (costs.get(id) ?? Infinity)) continue;
      costs.set(id, g);
      heap.push({ ...pose, g, f: g + distance(pose) * 1.05, parent: current, reverse: direction < 0 });
    }
  }
  return { path: [], visited, status: 'blocked' };
}

export function advanceVehicleRoute(vehicle, goal, dt, blocked) {
  const body = vehicle.bodies[0];
  const state = vehicle.navigation ||= { path: [], replan: 0, blockedFor: 0, status: 'waiting' };
  state.replan -= dt;
  const distance = Math.hypot(goal.x - body.x, goal.z - body.z);
  if (distance < 3) { vehicle.speed = 0; state.status = 'arrived'; return false; }
  const changed = !state.goal || Math.hypot(goal.x - state.goal.x, goal.z - state.goal.z) > 5;
  if (changed || (!state.path.length && state.replan <= 0) || state.blockedFor > 1) {
    const result = planVehicleRoute(body, goal, blocked);
    state.path = result.path; state.status = result.status; state.visited = result.visited;
    state.goal = { ...goal }; state.replan = 2; state.blockedFor = 0;
  }
  const next = state.path[0];
  if (!next || vehicle.tank <= 0) { vehicle.speed = 0; return false; }
  const dx = next.x - body.x, dz = next.z - body.z, segment = Math.hypot(dx, dz);
  const speed = Math.min(next.reverse ? 2.5 : 7, vehicle.maxSpeed, Math.max(1.5, distance * 0.55));
  const fraction = Math.min(1, speed * dt / Math.max(0.001, segment));
  const x = body.x + dx * fraction, z = body.z + dz * fraction;
  const yaw = body.yaw + angleDelta(next.yaw, body.yaw) * fraction;
  if (blocked(x, z, yaw)) {
    vehicle.speed = 0; state.blockedFor += dt; state.status = 'yielding';
    return false;
  }
  body.x = x; body.z = z; body.yaw = yaw;
  vehicle.speed = next.reverse ? -speed : speed;
  vehicle.tank = Math.max(0, vehicle.tank - speed * dt * 0.018);
  state.status = next.reverse ? 'reversing' : 'following';
  if (fraction >= 1) state.path.shift();
  return true;
}
