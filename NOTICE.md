# 素材与参考代码来源

## 写实人物

本轮采用 Microsoft Rocketbox 的 `Female_Adult_01`、`Female_Adult_03`、`Male_Adult_01`、`Male_Adult_07` 模型，以及同一项目的男女待机、走路、跑步和坐姿动作。模型为带皮肤与服装贴图的连续蒙皮骨骼人物，并非程序化几何体拼接人物。

- 上游：https://github.com/microsoft/Microsoft-Rocketbox
- 上游说明：https://github.com/microsoft/Microsoft-Rocketbox/blob/master/README.md
- 许可证：MIT，Copyright (c) 2020 Microsoft。完整文本保留于 `public/assets/humans/LICENSE.txt`。
- 导入入口：`tools/import-characters.ps1`。贴图缩至 1024 像素并转为 PNG；FBX 与动画保留本地文件，运行时不访问上游网络。

## 用户提供的参考游戏

`src/reference/combat-source.js` 中的步枪、双手、材质、特效、音效合成代码，以及港区集装箱、货船、救援艇和岸桥模型，来自用户提供的 `几猫国产3A大作_V1.html`。原文件 SHA-256：`9e55b5200b088adaf8e1152da04efc0d3b25e236e6baf2dee96f81e23e084966`。

导入入口为 `tools/import-reference.cjs <参考HTML路径>`。导入时移除参考文件自带的 Three.js 引擎以及后续敌人、游戏启动和界面代码，改为使用本项目的 Three.js。`src/reference/combat.js` 负责接口适配；伤害、弹药与输入仍只由本项目游戏逻辑处理，避免两套系统重复开火或重复伤害。此项来源记录不将参考代码声明为 Rocketbox 的 MIT 授权内容。

## 怪物与感染者（2026-12-10 替换）

生产路径已撤掉自制管腿螯行体，也替换了原有简化感染者。当前采用 vinish.dev 的 Zombie Walker、Zombie Brute、Bloated Zombie、Zombie Crawler、Blind Stalker、Deep Lurker、Werewolf 和 Hellhound：完整 GLB 蒙皮、模型材质与原生动作。

- 作者与来源：[Zombies](https://vinish.dev/free-3d-models/zombies)、[Monsters](https://vinish.dev/free-3d-models/monsters)、[Mythical Creatures](https://vinish.dev/free-3d-models/mythical-creatures)。
- 授权：CC BY 4.0。逐项鸣谢保留在 `public/assets/monsters/CREDITS.md`，游戏开始界面亦有鸣谢入口。
- 导入入口：`tools/import-monsters.cjs`；GLB 的作者字段保留，来源、SHA-256、尺寸和动作名记录于 `public/assets/monsters/manifest.json`。
- 运行时调整：配色、粗糙度、比例、动作融合、进化形态选择；素材不冒充原创制作。四足追猎型成熟后切换为直立兽源形态，人源感染体的晚期形态使用长肢潜猎模型。
- 《灵笼》是用户指定的视觉和生态设计参考，没有从该影视作品提取模型或贴图。下载候选中未选用的模型仍在忽略目录 `_assets_tmp/monster-candidates/`，不作为游戏资产发布。

旧 `public/assets/characters` 文件与 `tools/build.py` 仍保留以便追溯和回滚，不能用这份鸣谢替它们重新声明授权。

四足裂背兽的 Bite / Death 为本项目基于现有骨骼补制的咬击、收腿和侧倒动作，来源 GLB 不含这两项；侧倒接地使用变形后蒙皮采样。

怪物后续运行时改动：统一动作时序、姿态过渡滤波、按身体形态匹配碰撞、双足/四足/匍行接地、死亡蒙皮支撑；补制缺失的 Hit、匍行 Roar/Grab、兽源 Leap。游戏配置各形态昼夜活动和栖息区域；这些运行时动作与生态配置属于本项目改动，不作为素材作者的原生内容。

成熟兽源 Werewolf 的运行时 Death 改为补制的收肢侧倒，保留来源 Die 片段供追溯；不将补制动作声明为素材作者的原生作品。

## 丽丝形象定制

`public/assets/portraits/lis-reference.png` 为用户提供的角色参考图片，用于选角肖像和面部材质参考。`src/lis-appearance.js` 的头身、手脚解剖拓扑及原始权重来自上述 Microsoft Rocketbox Female_Adult_01（MIT）；运行时调整脸部比例、服装材质、发型、饰品、衣甲贴合权重与腕指、屈膝动作。原图片不因本项目的代码许可而重新声明授权。
