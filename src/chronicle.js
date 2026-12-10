import * as THREE from "three";
import { M } from "./util.js";

export const FIELD_NOTES = {
  outskirts: [
    "中继站的最后一条广播",
    "旧应急频道仍在循环：“内陆路网尚可通行，各车队自行寻找落脚点。”广播没有保证任何城市安全。车队可以继续迁徙，也可以在找到水源和退路后建立据点。",
  ],
  hospital: [
    "检验科 · 第七版留样记录",
    "样本里既有人源组织，也有河蟹、犬科和菌落。它们共享某些蛋白标记，传播路径却不一致。把所有异变体都叫“僵尸”，已经不能解释眼前的现象。",
  ],
  harbor: [
    "冷链货单 · 被划掉的收货方",
    "一批标为海洋修复材料的冷藏箱在停电前抵港。另一本日志却记载，码头工人在货船进港前已出现症状。这里可能有线索，还没有足够证据断言灾变源头。",
  ],
  coast: [
    "岸台录音 · 潮线之外",
    "渔民说，暴潮后礁石上长出了会呼吸的囊体。夜里见到的小艇并不总在救人：有些船交换药和淡水，有些只来收走幸存者留下的物资。",
  ],
  river: [
    "水文站 · 逆流的扩散",
    "上游样本也出现了相同菌丝。污染不会只沿河向下游走；货车、水禽、迁徙兽群都可能把它带到新的地方。桥能通车，不等于对岸就是安全地带。",
  ],
  forest: [
    "护林员的观察",
    "兽源异变体会追逐枪声，在倒下的感染体旁停留。摄食后的宿主体态开始变化；附近的潮囊寄主似乎让蜕变更快。清理摄食点和寄主，比单纯修高围墙更有用。",
  ],
  gas: [
    "灰线车队的留言",
    "燃料比钱有用。我们留了交易规则：先报数量，再看库存，不准拔枪。有人愿意送你一罐油，有人会为了同一罐油埋伏整晚。",
  ],
  valley: [
    "山口路牌背面",
    "“留下的人修了墙，走的人留下了下一站的坐标。”这条路已经被许多队伍走过。没有统一的撤离命令，每个据点都只能靠自己维持。",
  ],
};
export class Chronicle {
  constructor(game) {
    this.game = game;
    this.entries = [];
    this.visited = [];
    this.marker = null;
  }
  reset(data) {
    this.clear();
    this.entries = data?.entries || [];
    this.visited = data?.visited || [];
  }
  record(id, title, text) {
    if (this.entries.some((e) => e.id === id)) return;
    this.entries.push({
      id,
      title,
      text,
      day: this.game.day,
      region: this.game.stageType,
    });
    this.game.toast(`档案更新：${title} · J 查看`);
  }
  enter() {
    this.clear();
    const g = this.game,
      key = g.stageType;
    if (!this.visited.includes(key)) {
      this.visited.push(key);
      this.record(
        `arrival-${key}`,
        `抵达${g.world.cfg.name}`,
        `这片区域的建筑和物资会保留。你可以留下据点，也可以带着车队离开；当地的队伍和异变体不会因为你离开就变成无关紧要的背景。`,
      );
    }
    if (this.entries.some((e) => e.id === `evidence-${key}`)) return;
    const p = g.world.findSpot(16, 30, 5);
    if (!p) return;
    const root = new THREE.Group(),
      steel = M(0x3d4543, { rough: 0.7, metal: 0.3 }),
      paper = M(0xc3b784, { rough: 0.9 });
    const materials = [steel, paper],
      geometries = [];
    for (const [w, h, d, x, y, z, mat] of [
      [0.9, 0.6, 0.5, 0, 0.3, 0, steel],
      [0.65, 0.035, 0.35, 0, 0.62, 0, paper],
      [0.035, 0.8, 0.035, 0.35, 1, 0, steel],
    ]) {
      const geo = new THREE.BoxGeometry(w, h, d);
      geometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      root.add(mesh);
    }
    root.position.copy(p);
    g.scene.add(root);
    this.marker = { root, x: p.x, z: p.z, materials, geometries };
  }
  nearby() {
    const m = this.marker,
      p = this.game.player.pos;
    return m && Math.hypot(m.x - p.x, m.z - p.z) < 2.5;
  }
  inspect() {
    const key = this.game.stageType,
      note = FIELD_NOTES[key];
    if (!note) return;
    this.record(`evidence-${key}`, ...note);
    this.clear();
    this.game.ui.showJournal();
  }
  clear() {
    if (!this.marker) return;
    const m = this.marker;
    this.game.scene.remove(m.root);
    m.materials.forEach((x) => x.dispose());
    m.geometries.forEach((x) => x.dispose());
    this.marker = null;
  }
  data() {
    return { entries: this.entries, visited: this.visited };
  }
}
